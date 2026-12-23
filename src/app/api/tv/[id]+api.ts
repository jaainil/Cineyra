import { withDirectLinks } from '@/server/streaming-links';
import { getSeason, getShow } from '@/server/tmdb';
import { getMovieStats } from '@/server/community';
import { getRequestCountry } from '@/server/region';
import { enforceRateLimit } from '@/server/rate-limit';
import { apiError } from '@/server/log';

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
  try {
    if (season !== null) {
      const episodes = await getSeason(showId, Number(season));
      if (episodes === null) {
        return Response.json(
          { error: 'Season not found' },
          { status: 404, headers: { 'Cache-Control': 'no-store' } },
        );
      }
      return Response.json(
        { episodes },
        { headers: { 'Cache-Control': 'private, no-store', Vary: 'Authorization' } }
      );
    }
    const country = await getRequestCountry(request);
    const [show, community] = await Promise.all([
      getShow(showId, country).then((detail) => detail && withDirectLinks(detail, 'tv')),
      getMovieStats(showId, 'tv').catch(() => null),
    ]);
    if (!show) {
      return Response.json(
        { error: 'Series not found' },
        { status: 404, headers: { 'Cache-Control': 'no-store' } }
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
  } catch (error) {
    return apiError(request, 'tv.detail', error);
  }
}
