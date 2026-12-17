import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { UpstreamError } from '@/server/http-error';
import {
  discoverMovies,
  findMovies,
  getPerson,
  getSeason,
  getShows,
  getShow,
  resolveCatalogTitle,
  searchMovies,
} from '@/server/tmdb';

beforeEach(() => {
  vi.stubEnv('TMDB_API_KEY', 'test-key');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('keeps page-one offline fallbacks but propagates later-page outages', async () => {
  const fetchMock = vi.fn(async () => Response.json({}, { status: 503 }));
  vi.stubGlobal('fetch', fetchMock);

  const searchPage1 = await searchMovies('pagination outage query', 1);
  expect(searchPage1.source).toBe('offline');
  await expect(searchMovies('pagination outage query', 2)).rejects.toBeInstanceOf(UpstreamError);

  const discoverPage1 = await discoverMovies(undefined, 'popular', 1, undefined, 'US');
  expect(discoverPage1.source).toBe('offline');
  await expect(discoverMovies(undefined, 'popular', 2, undefined, 'US'))
    .rejects.toBeInstanceOf(UpstreamError);

  const findPage1 = await findMovies({ sort_by: 'popularity.desc', with_genres: '98765' }, 1, 'US');
  expect(findPage1.source).toBe('offline');
  await expect(findMovies({ sort_by: 'popularity.desc', with_genres: '98765' }, 2, 'US'))
    .rejects.toBeInstanceOf(UpstreamError);

  // Routes without offline data must surface outages instead of empty 200s.
  await expect(getShows('outage tv query')).rejects.toBeInstanceOf(UpstreamError);
});

it('returns null only for confirmed upstream 404s and throws on outages', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname;
    if (
      path.endsWith('/tv/940001') ||
      path.endsWith('/tv/940001/season/1') ||
      path.endsWith('/person/940001')
    ) {
      return Response.json({}, { status: 404 });
    }
    return Response.json({}, { status: 503 });
  }));

  await expect(getShow(940001)).resolves.toBeNull();
  await expect(getSeason(940001, 1)).resolves.toBeNull();
  await expect(getPerson(940001)).resolves.toBeNull();

  await expect(getShow(940002)).rejects.toMatchObject({ name: 'UpstreamError', upstreamStatus: 503 });
  await expect(getSeason(940002, 1)).rejects.toMatchObject({ name: 'UpstreamError', upstreamStatus: 503 });
  await expect(getPerson(940002)).rejects.toMatchObject({ name: 'UpstreamError', upstreamStatus: 503 });
});

it('resolves canonical movie metadata and runtime from TMDB detail', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/movie/940010')) {
      return Response.json({
        id: 940010,
        title: 'Canonical runtime film',
        poster_path: '/runtime.jpg',
        release_date: '2024-05-06',
        runtime: 137,
      });
    }
    if (path.endsWith('/movie/940011')) {
      return Response.json({
        id: 940011,
        title: 'Unknown runtime film',
        poster_path: null,
        release_date: '2024-05-06',
        runtime: 0,
      });
    }
    return Response.json({}, { status: 503 });
  }));

  await expect(resolveCatalogTitle('movie', 940010)).resolves.toEqual({
    title: 'Canonical runtime film',
    posterPath: '/runtime.jpg',
    releaseDate: '2024-05-06',
    runtime: 137,
  });
  await expect(resolveCatalogTitle('movie', 940011)).resolves.toEqual({
    title: 'Unknown runtime film',
    posterPath: null,
    releaseDate: '2024-05-06',
    runtime: null,
  });
  // Outages fall back to null so saving still works without trusting a client runtime.
  await expect(resolveCatalogTitle('movie', 940012)).resolves.toBeNull();
});
