import { getUserId, unauthorized } from '@/server/auth';
import { parseJsonBody } from '@/server/body';
import { decodeLibraryCursor, deleteEntry, ensureProfile, getLibrary, getLibraryPage, saveEntry } from '@/server/community';
import { deleteReleaseReminder } from '@/server/release-reminders';
import { invalidateRecommendations } from '@/server/recommendations';
import { enforceRateLimit } from '@/server/rate-limit';
import { apiError } from '@/server/log';
import { parseBoundedInt, readMediaType, readPosterPath, readReleaseDate, readTitle } from '@/server/validation';
import { resolveCatalogTitle } from '@/server/tmdb';

export async function GET(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'library-read',
    limit: 120,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;

  try {
    await ensureProfile(userId);
    // Cursor pagination keeps large accounts bounded; the client walks pages
    // for its full title map. Legacy ?offset= is still accepted for scripts.
    const url = new URL(request.url);
    const limit = parseBoundedInt(url.searchParams.get('limit'), 1, 200);
    if (url.searchParams.has('limit') && limit === null) {
      return Response.json({ error: 'Invalid limit' }, { status: 400 });
    }
    if (url.searchParams.has('offset')) {
      const offset = parseBoundedInt(url.searchParams.get('offset'), 0, 1_000_000) ?? 0;
      const entries = await getLibrary(userId, limit ?? 100, offset);
      return Response.json(
        { entries, nextCursor: null },
        { headers: { 'Cache-Control': 'private, no-store' } },
      );
    }
    const cursor = url.searchParams.get('cursor');
    if (cursor !== null && decodeLibraryCursor(cursor) === undefined) {
      return Response.json({ error: 'Invalid cursor' }, { status: 400 });
    }
    const page = await getLibraryPage(userId, { limit: limit ?? 100, cursor });
    return Response.json(page, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return apiError(request, 'library.read', error);
  }
}

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'library-write',
    limit: 120,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  const movieId = Number(body?.movieId);
  if (!Number.isInteger(movieId) || movieId < 1 || movieId > 2147483647) {
    return Response.json({ error: 'movieId is required' }, { status: 400 });
  }

  const mediaType = readMediaType(body?.mediaType);
  if (!mediaType) {
    return Response.json({ error: 'mediaType must be movie or tv' }, { status: 400 });
  }
  if (body?.status === 'none') {
    try {
      await deleteEntry(userId, movieId, mediaType);
      await deleteReleaseReminder(userId, movieId, mediaType);
    } catch (error) {
      return apiError(request, 'library.delete', error);
    }
    await invalidateRecommendations(userId);
    return Response.json(
      { entry: null, removed: true },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  if (body?.status !== 'watchlist' && body?.status !== 'watched') {
    return Response.json({ error: 'status must be watchlist, watched or none' }, { status: 400 });
  }

  const title = readTitle(body?.title);
  if (!title) {
    return Response.json({ error: 'title is required' }, { status: 400 });
  }

  let rating: number | null | undefined;
  if (body.rating !== undefined) {
    if (body.rating === null) {
      rating = null;
    } else {
      const value = Number(body.rating);
      if (!Number.isInteger(value) || value < 1 || value > 10) {
        return Response.json({ error: 'rating must be 1-10' }, { status: 400 });
      }
      rating = value;
    }
  }

  let runtime: number | null | undefined;
  if (body.runtime !== undefined) {
    if (body.runtime === null) {
      runtime = null;
    } else {
      const value = Number(body.runtime);
      if (value === 0) runtime = null;
      else if (!Number.isInteger(value) || value < 1 || value > 1500) {
        return Response.json({ error: 'runtime must be 1-1500 minutes' }, { status: 400 });
      } else runtime = value;
    }
  }

  // Prefer TMDB's canonical title/poster/date for this id when reachable, so
  // a client cannot file arbitrary titles under real ids in the feed.
  const canonical = await resolveCatalogTitle(mediaType, movieId);
  let entry;
  try {
    entry = await saveEntry(userId, {
      movieId,
      mediaType,
      title: canonical?.title ?? title,
      posterPath: canonical ? readPosterPath(canonical.posterPath) : readPosterPath(body.posterPath),
      releaseDate: canonical?.releaseDate
        ? readReleaseDate(canonical.releaseDate)
        : readReleaseDate(body.releaseDate),
      status: body.status,
      preserveWatched: body.preserveWatched === true,
      tvManuallyWatched: typeof body.tvManuallyWatched === 'boolean' ? body.tvManuallyWatched : undefined,
      rating,
      favorite: typeof body.favorite === 'boolean' ? body.favorite : undefined,
      runtime,
    });
  } catch (error) {
    return apiError(request, 'library.save', error);
  }

  await invalidateRecommendations(userId);
  return Response.json({ entry }, { headers: { 'Cache-Control': 'private, no-store' } });
}
