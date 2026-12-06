import { getSeason, getShow } from '@/server/tmdb';
import { getMovieStats } from '@/server/community';
import { getRequestCountry } from '@/server/region';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request, { id }: Record<string, string>) {
  const limited = await enforceRateLimit(request, {
    name: 'tv-detail',
    limit: 120,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const showId = Number(id);
  const season = new URL(request.url).searchParams.get('season');
  if (!Number.isSafeInteger(showId) || showId < 1 || showId > 2147483647 ||
      (season !== null && !/^\d{1,4}$/.test(season))) {
    return Response.json({ error: 'Invalid show or season' }, { status: 400 });
  }
  if (season !== null) {
    const episodes = await getSeason(showId, Number(season));
    if (episodes === null) {
      return Response.json(
        { error: 'Episodes are unavailable right now. Try again in a moment.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    return Response.json(
      { episodes },
      { headers: { 'Cache-Control': 'private, no-store', Vary: 'Authorization' } }
    );
  }
  const country = await getRequestCountry(request);
  const [show, community] = await Promise.all([
    getShow(showId, country),
    getMovieStats(showId, 'tv').catch(() => null),
  ]);
  if (!show) {
    return Response.json(
      { error: 'This series is unavailable right now. Try again in a moment.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  return Response.json(
    { ...show, community },
    {
      headers: {
        'Cache-Control': 'private, no-store',
        Vary: 'Authorization',
        'X-Country': country,
      },
    }
  );
}
