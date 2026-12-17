import { afterEach, expect, it, vi } from 'vitest';

const tmdb = vi.hoisted(() => ({
  searchMulti: vi.fn(),
  getSearchCorpus: vi.fn(async () => []),
}));
vi.mock('@/server/tmdb', () => tmdb);
vi.mock('@/server/rate-limit', () => ({ enforceRateLimit: vi.fn(async () => null) }));

import { searchCatalog } from '@/server/search';
import { GET } from '@/app/api/search+api';

afterEach(() => {
  vi.clearAllMocks();
});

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
