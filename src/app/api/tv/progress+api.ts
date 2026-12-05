import { getUserId, unauthorized } from '@/server/auth';
import { parseJsonBody } from '@/server/body';
import { getSql } from '@/server/db';
import { getSeason, getShow } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';
import { deleteTvEntry, removeTvEpisodes, saveTvProgress } from '@/server/tv-progress';
import { parseBoundedInt } from '@/server/validation';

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
  const limit = parseBoundedInt(params.get('limit'), 1, 10_000);
  if (params.has('limit') && limit === null) {
    return Response.json({ error: 'Invalid limit' }, { status: 400 });
  }
  const offset = parseBoundedInt(params.get('offset'), 0, 1_000_000) ?? 0;
  return readProgress(userId, limit ?? 10_000, offset);
}

async function readProgress(userId: string, episodesLimit = 10_000, episodesOffset = 0) {
  const sql = getSql();
  const [shows, episodes] = await Promise.all([
    sql`select movie_id as id, title, poster_path as "posterPath", release_date as "releaseDate"
        from public.entries where user_id = ${userId} and media_type = 'tv' order by updated_at desc`,
    // Optional pagination for very large episode histories (bounded by the
    // caller); the app's default read remains the complete set.
    sql`select show_id as "showId", season, episode, watched_at as "watchedAt"
        from public.tv_episodes_watched where user_id = ${userId}
        order by watched_at desc, show_id, season, episode
        limit ${Math.min(Math.max(Math.floor(episodesLimit) || 0, 0), 10_000)} offset ${Math.max(Math.floor(episodesOffset) || 0, 0)}`,
  ]);
  return Response.json({ shows, episodes }, { headers: { 'Cache-Control': 'no-store' } });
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
  const isEpisode = episode !== undefined;
  if ((isSeason && (!Number.isInteger(season) || season < 0 || season > 9999)) ||
      (isEpisode && (!isSeason || !Number.isInteger(episode) || episode < 1 || episode > 9999))) {
    return Response.json({ error: 'Invalid season or episode' }, { status: 400 });
  }

  const today = new Date().toISOString().slice(0, 10);
  const date = body.watchedOn;
  if (date !== undefined && (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      date < '1900-01-01' || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date || date > today)) {
    return Response.json({ error: 'Use a valid watch date no later than today (YYYY-MM-DD).' }, { status: 400 });
  }
  if (watched) {
    const episodes = isSeason ? await getSeason(id, season) : [];
    if (episodes === null) {
      // TMDB could not be read — retryable 503, not "no episodes had aired".
      return Response.json(
        { error: 'Could not load episodes right now. Try again in a moment.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    const available = episodes.filter((item) =>
      item.airDate && item.airDate <= (date ?? today) && (!isEpisode || item.number === episode)
    );
    if (isSeason && !available.length) {
      return Response.json({ error: 'No matching episodes had aired by that watch date.' }, { status: 400 });
    }
    const show = await getShow(id);
    if (!show) {
      return Response.json(
        { error: 'Could not load this series right now. Try again in a moment.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const watchedAt = date ? `${date}T12:00:00Z` : null;
    await saveTvProgress(userId, show, watchedAt, season, available);
  } else if (isSeason) {
    await removeTvEpisodes(userId, id, season, episode);
  } else {
    await deleteTvEntry(userId, id);
  }
  return readProgress(userId);
}
