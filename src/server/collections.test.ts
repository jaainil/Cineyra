import { afterEach, expect, it, vi } from 'vitest';

import { getCollection } from '@/server/collections';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('lists a film series in release order with undated films last', async () => {
  vi.stubEnv('TMDB_API_KEY', 'fixture');
  const fetch = vi.fn(async (_url: URL) => Response.json({
    id: 263,
    name: 'Fixture Trilogy',
    overview: 'Three films.',
    parts: [
      { id: 4, title: 'Announced', release_date: '' },
      { id: 2, title: 'Second', release_date: '2008-07-16' },
      { id: 1, title: 'First', release_date: '2005-06-10' },
    ],
  }));
  vi.stubGlobal('fetch', fetch);

  const result = await getCollection('263');
  expect(String(fetch.mock.calls[0][0])).toContain('/collection/263');
  expect(result?.collection).toMatchObject({ id: '263', title: 'Fixture Trilogy', count: 3 });
  expect(result?.movies.map((movie) => movie.title)).toEqual(['First', 'Second', 'Announced']);
});

it('returns nothing for a missing series or an unknown list', async () => {
  vi.stubEnv('TMDB_API_KEY', 'fixture');
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({}, { status: 404 })));
  expect(await getCollection('999999')).toBeNull();
  expect(await getCollection('not-a-list')).toBeNull();
});
