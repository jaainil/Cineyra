import { getUserId, unauthorized } from '@/server/auth';
import { deleteEntry, ensureProfile, getLibrary, saveEntry } from '@/server/community';
import { deleteReleaseReminder } from '@/server/release-reminders';
import { invalidateRecommendations } from '@/server/recommendations';
import { enforceRateLimit } from '@/server/rate-limit';
import { apiError } from '@/server/log';
import { readMediaType, readPosterPath, readReleaseDate, readTitle } from '@/server/validation';
import { indianShowTimestamp, ticketFields, type Ticket } from '@/lib/ticket';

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

  await ensureProfile(userId);
  const entries = await getLibrary(userId);
  return Response.json({ entries });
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

  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const movieId = Number(body?.movieId);
  if (!Number.isInteger(movieId) || movieId < 1 || movieId > 2147483647) {
    return Response.json({ error: 'movieId is required' }, { status: 400 });
  }

  const mediaType = readMediaType(body?.mediaType);
  if (body?.status === 'none') {
    await deleteEntry(userId, movieId, mediaType);
    await deleteReleaseReminder(userId, movieId, mediaType);
    invalidateRecommendations(userId);
    return Response.json({ entry: null, removed: true });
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

  const ticket = readTicket(body.ticket);
  const screening = ticket && indianShowTimestamp(ticket.date, ticket.time);
  if (screening && Date.parse(screening) > Date.now()) {
    return Response.json({ error: 'This screening hasn’t happened yet.' }, { status: 400 });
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

  let entry;
  try {
    entry = await saveEntry(userId, {
      movieId,
      mediaType,
      title,
      posterPath: readPosterPath(body.posterPath),
      releaseDate: readReleaseDate(body.releaseDate),
      status: body.status,
      preserveWatched: body.preserveWatched === true,
      tvManuallyWatched: typeof body.tvManuallyWatched === 'boolean' ? body.tvManuallyWatched : undefined,
      rating,
      favorite: typeof body.favorite === 'boolean' ? body.favorite : undefined,
      runtime,
      ticket,
      screening: screening || undefined,
    });
  } catch (error) {
    return apiError(request, 'library.save', error);
  }

  invalidateRecommendations(userId);
  return Response.json({ entry });
}

function readTicket(value: unknown) {
  if (!value || typeof value !== 'object') return undefined;
  const ticket = value as Record<string, unknown>;
  return Object.fromEntries(ticketFields.map(([key]) => [
    key, typeof ticket[key] === 'string' ? ticket[key].trim().slice(0, 160) : '',
  ])) as Ticket;
}
