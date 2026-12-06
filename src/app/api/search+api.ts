import { searchCatalog } from '@/server/search';
import { getSearchCorpus } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'search',
    limit: 60,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const params = new URL(request.url).searchParams;
  const pageParam = Number(params.get('page'));
  const page = Number.isInteger(pageParam) && pageParam > 0 && pageParam <= 10 ? pageParam : 1;
  const query = (params.get('query') ?? '').trim().slice(0, 120);
  // Warm the typo-recovery corpus in the background so the first miss is fast.
  void getSearchCorpus().catch(() => undefined);
  const results = await searchCatalog(query, page);
  return Response.json(results, {
    headers: {
      'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=600',
    },
  });
}
