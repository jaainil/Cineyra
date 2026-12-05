import { getMovieStats } from '@/server/community';
import { getRequestCountry } from '@/server/region';
import { getMovieDetail } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request, { id }: Record<string, string>) {
  const limited = await enforceRateLimit(request, {
    name: 'movie-detail',
    limit: 120,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const movieId = Number(id);
  if (!Number.isSafeInteger(movieId) || movieId < 1 || movieId > 2147483647) {
    return Response.json({ error: 'Invalid movie id' }, { status: 400 });
  }

  const country = await getRequestCountry(request);
  const [movie, community] = await Promise.all([
    getMovieDetail(movieId, country),
    getMovieStats(movieId).catch(() => null),
  ]);

  if (!movie) {
    return Response.json({ error: 'Movie not found' }, { status: 404 });
  }

  return Response.json(
    { ...movie, community: community ?? undefined },
    {
      headers: {
        'Cache-Control': 'private, no-store',
        Vary: 'Authorization',
        'X-Country': country,
      },
    }
  );
}
