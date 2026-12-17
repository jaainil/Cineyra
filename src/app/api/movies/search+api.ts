import { MAX_SEARCH_PAGE, searchCatalog } from '@/server/search';
import { searchMovies } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';
import { apiError } from '@/server/log';
import { readBoundedInt } from '@/server/validation';
import type { MovieSummary, SearchResults } from '@/types/movie';

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'movies-search',
    limit: 60,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const url = new URL(request.url);
  const query = (url.searchParams.get('query') ?? '').trim().slice(0, 120);
  const pageParam = url.searchParams.get('page');
  const page = pageParam === null ? 1 : readBoundedInt(pageParam, 1, MAX_SEARCH_PAGE);
  if (page === null) {
    return Response.json({ error: 'Invalid page' }, { status: 400 });
  }

  try {
    // Empty queries keep the old discovery behaviour.
    if (!query) {
      return Response.json(await searchMovies('', page), {
        headers: {
          'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=600',
        },
      });
    }

    const catalog = await searchCatalog(query, page);
    // Exact TMDB hits: the dedicated movie endpoint returns true movie-only
    // totals (the multi-search totals cover TV too, and filtering its slice
    // fabricates counts). Fuzzy/offline catalog results keep catalog totals,
    // which describe exactly the returned set.
    if (!catalog.fuzzy && catalog.source === 'tmdb') {
      const direct = await searchMovies(query, page);
      return Response.json({ ...direct, fuzzy: false }, {
        headers: {
          'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=600',
        },
      });
    }
    const results: MovieSummary[] = catalog.results
      .filter((item) => item.mediaType === 'movie')
      .map((item) => ({
        id: item.id,
        mediaType: 'movie',
        title: item.title,
        overview: item.overview,
        posterPath: item.posterPath,
        backdropPath: null,
        releaseDate: item.releaseDate,
        voteAverage: item.voteAverage,
        voteCount: item.voteCount,
        genreIds: item.genreIds,
        originalLanguage: item.originalLanguage,
        popularity: item.popularity,
      }));

    const payload: SearchResults & { fuzzy?: boolean } = {
      page: catalog.page,
      totalPages: catalog.totalPages,
      totalResults: results.length,
      results,
      source: catalog.source,
      fuzzy: catalog.fuzzy,
    };
    return Response.json(payload, {
      headers: {
        'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=600',
      },
    });
  } catch (error) {
    return apiError(request, 'movies.search', error);
  }
}
