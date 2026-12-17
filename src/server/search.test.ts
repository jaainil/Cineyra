import { afterEach, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/search+api';
import { searchCatalog } from '@/server/search';

const tmdb = vi.hoisted(() => ({
  searchMulti: vi.fn(),
  getSearchCorpus: vi.fn(async () => []),
}));
vi.mock('@/server/tmdb', () => tmdb);
vi.mock('@/server/rate-limit', () => ({ enforceRateLimit: vi.fn(async () => null) }));

afterEach(() => {
  vi.clearAllMocks();
});

function searchItem(id: number, title: string) {
  return {
    id,
    mediaType: 'movie' as const,
    title,
    overview: '',
    posterPath: null,
    releaseDate: '2024-01-01',
    voteAverage: 7,
    voteCount: 100,
    genreIds: [],
    originalLanguage: 'en',
    popularity: 10,
  };
}

it('passes later pages through the route and preserves the upstream pagination limit', async () => {
  tmdb.searchMulti.mockResolvedValueOnce({ page: 11, totalPages: 500, totalResults: 10000, results: [] });
  const response = await GET(new Request('https://example.test/api/search?query=later-page-fixture&page=11'));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ page: 11, totalPages: 500, results: [], source: 'tmdb' });
  expect(tmdb.searchMulti).toHaveBeenCalledWith('later-page-fixture', 11);
});

it('rejects invalid pages rather than replaying page one', async () => {
  for (const page of ['0', '501', '1.5', 'abc']) {
    const response = await GET(new Request('https://example.test/api/search?query=fixture&page=' + page));
    expect(response.status).toBe(400);
  }
  expect(tmdb.searchMulti).not.toHaveBeenCalled();
});

it('does not substitute offline page-one results when a later page fails', async () => {
  tmdb.searchMulti.mockRejectedValueOnce(new Error('upstream unavailable'));
  await expect(searchCatalog('outage-fixture', 2)).rejects.toThrow('upstream unavailable');
  tmdb.searchMulti.mockResolvedValueOnce({ page: 2, totalPages: 2, totalResults: 21, results: [] });
  expect(await searchCatalog('outage-fixture', 2)).toMatchObject({ page: 2, totalPages: 2, results: [], source: 'tmdb' });
  expect(tmdb.searchMulti).toHaveBeenCalledTimes(2);
});

it('keeps concurrent query/page responses isolated and caches them separately', async () => {
  let resolveSlow: (value: unknown) => void = () => {};
  const slowResponse = new Promise((resolve) => {
    resolveSlow = resolve;
  });
  tmdb.searchMulti.mockImplementation(async (query: string, page: number) => {
    if (query === 'slowquery-race') return slowResponse;
    return {
      page,
      totalPages: 5,
      totalResults: 100,
      results: [searchItem(2, 'fastquery-race movie')],
    };
  });

  const slow = searchCatalog('slowquery-race', 3);
  const fast = searchCatalog('fastquery-race', 2);
  const fastResult = await fast;
  expect(fastResult).toMatchObject({ page: 2, totalPages: 5, totalResults: 100, source: 'tmdb' });
  expect(fastResult.results.map((item) => item.title)).toEqual(['fastquery-race movie']);

  resolveSlow({
    page: 3,
    totalPages: 7,
    totalResults: 70,
    results: [searchItem(1, 'slowquery-race movie')],
  });
  const slowResult = await slow;
  expect(slowResult).toMatchObject({ page: 3, totalPages: 7, totalResults: 70, source: 'tmdb' });
  expect(slowResult.results.map((item) => item.title)).toEqual(['slowquery-race movie']);

  // Both cached entries remain tied to their own query/page pair.
  await expect(searchCatalog('fastquery-race', 2)).resolves.toMatchObject({
    page: 2,
    totalResults: 100,
  });
  await expect(searchCatalog('slowquery-race', 3)).resolves.toMatchObject({
    page: 3,
    totalPages: 7,
  });
  expect(tmdb.searchMulti).toHaveBeenCalledTimes(2);
});

it('does not let one failed query pollute another query or page', async () => {
  tmdb.searchMulti.mockImplementation(async (query: string, page: number) => {
    if (query === 'failed-query-race') throw new Error('upstream unavailable');
    return {
      page,
      totalPages: 4,
      totalResults: 40,
      results: [searchItem(3, 'healthy-query-race result')],
    };
  });

  const failed = searchCatalog('failed-query-race', 2);
  const healthy = searchCatalog('healthy-query-race', 2);
  await expect(failed).rejects.toThrow('upstream unavailable');
  await expect(healthy).resolves.toMatchObject({ page: 2, totalPages: 4, source: 'tmdb' });
  expect((await searchCatalog('healthy-query-race', 2)).results[0]?.id).toBe(3);
});
