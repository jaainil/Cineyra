import { isCountryProvider } from '@/server/providers';
import { getRequestCountry } from '@/server/region';
import { discoverMovies, type DiscoverSort } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';
import { apiError } from '@/server/log';
import { readBoundedInt } from '@/server/validation';

const SORTS: DiscoverSort[] = ['popular', 'top_rated', 'newest'];

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'movies-discover',
    limit: 120,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const url = new URL(request.url);
  const country = await getRequestCountry(request);
  const genreParam = url.searchParams.get('genre');
  const genre = genreParam ? readBoundedInt(genreParam, 1, 2_147_483_647) : undefined;
  if (genre === null) {
    return Response.json({ error: 'Invalid genre' }, { status: 400 });
  }
  const sortParam = url.searchParams.get('sort') as DiscoverSort | null;
  const sort = sortParam && SORTS.includes(sortParam) ? sortParam : 'popular';
  const pageParam = url.searchParams.get('page');
  const parsedPage = pageParam === null ? 1 : readBoundedInt(pageParam, 1, 500);
  if (parsedPage === null) {
    return Response.json({ error: 'Invalid page' }, { status: 400 });
  }
  const page = parsedPage;
  const providerParam = Number(url.searchParams.get('provider'));
  const provider =
    Number.isSafeInteger(providerParam) && providerParam > 0 &&
    (await isCountryProvider(providerParam, country).catch(() => false))
      ? providerParam
      : undefined;

  try {
    const results = await discoverMovies(genre, sort, page, provider, country);
    return Response.json(results, {
      headers: {
        'Cache-Control': 'private, no-store',
        Vary: 'Authorization',
        'X-Country': country,
      },
    });
  } catch (error) {
    return apiError(request, 'movies.discover', error);
  }
}
