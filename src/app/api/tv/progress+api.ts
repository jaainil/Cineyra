import { getUserId, unauthorized } from '@/server/auth';
import { parseJsonBody } from '@/server/body';
import { apiError } from '@/server/log';
import { getSeason, getShow } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';
import {
  deleteTvEntry,
  getTvProgressPage,
  removeTvEpisodes,
  saveTvProgress,
} from '@/server/tv-progress';
import { readBoundedInt } from '@/server/validation';

const DEFAULT_PROGRESS_LIMIT = 500;
const MAX_PROGRESS_LIMIT = 2000;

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
  const isEpisode = episode !== undefined;
  if ((isSeason && (!Number.isInteger(season) || season < 0 || season > 9999)) ||
      (isEpisode && (!isSeason || !Number.isInteger(episode) || episode < 1 || episode > 9999))) {
    return Response.json({ error: 'Invalid season or episode' }, { status: 400 });
  }

  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  // A viewer's local "today" can be up to UTC+14, so accept date-only input
  // up to tomorrow UTC while ensuring the stored timestamp never lies ahead.
  const latestWatchDate = new Date(now.getTime() + 14 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const date = body.watchedOn;
  if (date !== undefined && (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      date < '1900-01-01' || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date || date > latestWatchDate)) {
    return Response.json({ error: 'Use a valid watch date no later than today (YYYY-MM-DD).' }, { status: 400 });
  }
  try {
    if (watched) {
      const episodes = isSeason ? await getSeason(id, season) : [];
      if (episodes === null) {
        return Response.json(
          { error: 'Season not found' },
          { status: 404, headers: { 'Cache-Control': 'no-store' } },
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
          { error: 'Series not found' },
          { status: 404, headers: { 'Cache-Control': 'no-store' } }
        );
      }
      const watchedAt = date
        ? new Date(Math.min(Date.parse(`${date}T12:00:00Z`), now.getTime())).toISOString()
        : null;
      await saveTvProgress(userId, show, watchedAt, season, available);
    } else if (isSeason) {
      await removeTvEpisodes(userId, id, season, episode);
    } else {
      await deleteTvEntry(userId, id);
    }
    const page = await getTvProgressPage(userId, { showId: id, limit: MAX_PROGRESS_LIMIT });
    return Response.json(page, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(request, 'tv.progress.write', error);
  }
}
