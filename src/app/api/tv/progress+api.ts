import { getUserId, unauthorized } from '@/server/auth';
import { parseJsonBody } from '@/server/body';
import { mapEntry } from '@/server/community';
import { getSql } from '@/server/db';
import { apiError } from '@/server/log';
import { getSeason, getShow } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';
import {
  deleteTvEntry,
  getTvProgressPage,
  removeTvEpisodes,
  saveTvProgress,
} from '@/server/tv-progress';
import { isUnreleased, readBoundedInt, readWatchDate, unreleasedResponse } from '@/server/validation';
import type { EpisodeProgressUpdate } from '@/types/tv';

const DEFAULT_PROGRESS_LIMIT = 500;
const MAX_PROGRESS_LIMIT = 2000;
const MAX_EPISODE_BATCH = 500;

async function getEpisodeUpdate(
  userId: string, showId: number, season: number, numbers?: number[],
): Promise<EpisodeProgressUpdate> {
  const sql = getSql();
  const [entries, episodes] = await sql.transaction([
    sql`select id, movie_id, media_type, title, poster_path, release_date, status, rating,
               favorite, watched_at, updated_at, runtime_minutes, tv_manually_watched
        from public.entries
        where user_id = ${userId}::uuid and movie_id = ${showId} and media_type = 'tv'`,
    sql`select show_id as "showId", season, episode, watched_at as "watchedAt"
        from public.tv_episodes_watched
        where user_id = ${userId}::uuid and show_id = ${showId} and season = ${season}
          and (${numbers ?? null}::int[] is null or episode = any(${numbers ?? null}::int[]))`,
  ]);
  return {
    showId,
    entry: entries[0] ? mapEntry(entries[0]) : null,
    episodes: episodes as EpisodeProgressUpdate['episodes'],
  };
}

export async function GET(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();
  const limited = await enforceRateLimit(request, {
    name: 'tv-progress-read',
    limit: 120,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;

  const params = new URL(request.url).searchParams;
  let limit = DEFAULT_PROGRESS_LIMIT;
  if (params.has('limit')) {
    const parsed = readBoundedInt(params.get('limit'), 1, MAX_PROGRESS_LIMIT);
    if (parsed === null) return Response.json({ error: 'Invalid limit' }, { status: 400 });
    limit = parsed;
  }
  let offset = 0;
  if (params.has('offset')) {
    const parsed = readBoundedInt(params.get('offset'), 0, 1_000_000);
    if (parsed === null) return Response.json({ error: 'Invalid offset' }, { status: 400 });
    offset = parsed;
  }
  let showId: number | undefined;
  if (params.has('showId')) {
    const parsed = Number(params.get('showId'));
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 2147483647) {
      return Response.json({ error: 'Invalid showId' }, { status: 400 });
    }
    showId = parsed;
  }

  try {
    const page = await getTvProgressPage(userId, { showId, limit, offset });
    return Response.json(page, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(request, 'tv.progress.read', error);
  }
}

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();
  const limited = await enforceRateLimit(request, {
    name: 'tv-progress-write',
    limit: 120,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;
  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body as Record<string, any> | null;
  if (!body || typeof body !== 'object') {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const id = body?.id;
  if (!Number.isInteger(id) || id < 1 || id > 2147483647 || typeof body.watched !== 'boolean') {
    return Response.json({ error: 'Invalid progress update' }, { status: 400 });
  }
  const { season, episode, watched } = body;
  const isSeason = season !== undefined;
  // `episodes` lets quick taps travel as one write. Those clients also send
  // `episode`, so a server without batching never reads it as a whole season.
  const requested: unknown = body.episodes ?? (episode === undefined ? undefined : [episode]);
  const isEpisode = requested !== undefined;
  if ((isSeason && (!Number.isInteger(season) || season < 0 || season > 9999)) ||
      (isEpisode && (!isSeason || !Array.isArray(requested) || !requested.length ||
        requested.length > MAX_EPISODE_BATCH ||
        requested.some((number) => !Number.isInteger(number) || number < 1 || number > 9999)))) {
    return Response.json({ error: 'Invalid season or episode' }, { status: 400 });
  }

  const numbers = requested as number[] | undefined;

  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const watchDate = body.watchedOn === undefined ? null : readWatchDate(body.watchedOn, now);
  if (body.watchedOn !== undefined && !watchDate) {
    return Response.json({ error: 'Use a valid watch date no later than today (YYYY-MM-DD).' }, { status: 400 });
  }
  const date = watchDate?.date;
  try {
    if (watched) {
      const [episodes, show] = await Promise.all([isSeason ? getSeason(id, season) : [], getShow(id)]);
      if (episodes === null) {
        return Response.json(
          { error: 'Season not found' },
          { status: 404, headers: { 'Cache-Control': 'no-store' } },
        );
      }
      const available = episodes.filter((item) =>
        item.airDate && item.airDate <= (date ?? today) && (!numbers || numbers.includes(item.number))
      );
      if (!show) {
        return Response.json(
          { error: 'Series not found' },
          { status: 404, headers: { 'Cache-Control': 'no-store' } }
        );
      }
      // Also covers specials that aired before the series itself premieres.
      if (isUnreleased(show.releaseDate, now)) return unreleasedResponse();
      if (isSeason && !available.length) {
        return Response.json({ error: 'No matching episodes had aired by that watch date.' }, { status: 400 });
      }
      await saveTvProgress(userId, show, watchDate?.watchedAt ?? null, season, available);
    } else if (isSeason) {
      await removeTvEpisodes(userId, id, season, numbers);
    } else {
      await deleteTvEntry(userId, id);
    }
    const result = isSeason && body.response === 'episode-update'
      ? await getEpisodeUpdate(userId, id, season, numbers)
      : await getTvProgressPage(userId, { showId: id, limit: MAX_PROGRESS_LIMIT });
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(request, 'tv.progress.write', error);
  }
}
