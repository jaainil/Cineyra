import { isCountryProvider } from '@/server/providers';
import { getRequestCountry } from '@/server/region';
import { discoverMovies, type DiscoverSort } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';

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
  const genre = genreParam ? Number(genreParam) : undefined;
  const sortParam = url.searchParams.get('sort') as DiscoverSort | null;
  const sort = sortParam && SORTS.includes(sortParam) ? sortParam : 'popular';
  const page = Math.min(500, Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1));
  const providerParam = Number(url.searchParams.get('provider'));
  const provider =
    Number.isSafeInteger(providerParam) && providerParam > 0 &&
    (await isCountryProvider(providerParam, country).catch(() => false))
      ? providerParam
      : undefined;

  const results = await discoverMovies(genre, sort, page, provider, country);
  return Response.json(results, {
    headers: {
      'Cache-Control': 'private, no-store',
      Vary: 'Authorization',
      'X-Country': country,
    },
  });
}
