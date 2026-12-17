import { MAX_SEARCH_PAGE, searchCatalog } from '@/server/search';
import { apiError } from '@/server/log';
import { getSearchCorpus } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';
import { readBoundedInt } from '@/server/validation';

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'search',
    limit: 60,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const params = new URL(request.url).searchParams;
  const pageParam = params.get('page');
  const page = pageParam === null ? 1 : readBoundedInt(pageParam, 1, MAX_SEARCH_PAGE);
  if (page === null) {
    return Response.json({ error: 'Invalid page' }, { status: 400 });
  }
  const query = (params.get('query') ?? '').trim().slice(0, 120);
  // Warm the typo-recovery corpus in the background so the first miss is fast.
  void getSearchCorpus().catch(() => undefined);
  try {
    const results = await searchCatalog(query, page);
    return Response.json(results, {
      headers: {
        'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=600',
      },
    });
  } catch (error) {
    return apiError(request, 'catalog.search', error);
  }
}
