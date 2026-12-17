import { getRequestCountry } from '@/server/region';
import { getReleaseCalendar, getSeasonReleases } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';
import { apiError } from '@/server/log';
import { readReleaseDate } from '@/server/validation';

function monthBounds() {
  const now = new Date();
  const from = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1));
  const to = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 0));
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'movies-calendar',
    limit: 30,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const url = new URL(request.url);
  const defaults = monthBounds();
  // readReleaseDate rejects impossible dates like 2026-02-30 (regex alone
  // lets them through and JS Date silently normalizes them).
  const from = readReleaseDate(url.searchParams.get('from') ?? defaults.from);
  const to = readReleaseDate(url.searchParams.get('to') ?? defaults.to);

  if (!from || !to) {
    return Response.json({ error: 'Use YYYY-MM-DD dates' }, { status: 400 });
  }
  if (from > to) {
    return Response.json({ error: 'The start date must be before the end date' }, { status: 400 });
  }

  const span = (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86400000;
  if (!Number.isFinite(span) || span > 62) {
    return Response.json({ error: 'Choose a range of two months or less' }, { status: 400 });
  }

  const country = await getRequestCountry(request);
  try {
    const [calendar, seasons] = await Promise.all([
      getReleaseCalendar(from, to, country),
      getSeasonReleases(from, to, country).catch(() => null),
    ]);
    return Response.json(
      { from, to, ...calendar, seasons },
      {
        headers: {
          'Cache-Control': 'private, no-store',
          Vary: 'Authorization',
          'X-Country': country,
        },
      }
    );
  } catch (error) {
    return apiError(request, 'movies.calendar', error);
  }
}
