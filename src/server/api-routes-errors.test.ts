import { afterEach, expect, it, vi } from 'vitest';

import { UpstreamError } from '@/server/http-error';

const tmdb = vi.hoisted(() => ({
  getMovieDetail: vi.fn(),
  getShow: vi.fn(),
  getSeason: vi.fn(),
  getShows: vi.fn(),
  getNewTvReleases: vi.fn(),
  searchPeople: vi.fn(),
  getPerson: vi.fn(),
  getCompany: vi.fn(),
  searchMovies: vi.fn(),
  discoverMovies: vi.fn(),
}));
const search = vi.hoisted(() => ({
  MAX_SEARCH_PAGE: 500,
  searchCatalog: vi.fn(),
}));
const community = vi.hoisted(() => ({
  getMovieStats: vi.fn(async () => null),
}));
const collections = vi.hoisted(() => ({
  getCollection: vi.fn(),
}));
const region = vi.hoisted(() => ({
  getRequestCountry: vi.fn(async () => 'US'),
}));
const rateLimit = vi.hoisted(() => ({
  enforceRateLimit: vi.fn(async () => null),
}));

vi.mock('@/server/tmdb', () => tmdb);
vi.mock('@/server/search', () => search);
vi.mock('@/server/community', () => community);
vi.mock('@/server/collections', () => collections);
vi.mock('@/server/region', () => region);
vi.mock('@/server/rate-limit', () => rateLimit);
vi.mock('@/server/providers', () => ({ isCountryProvider: vi.fn(async () => false) }));

import { GET as movieDetail } from '@/app/api/movies/[id]+api';
import { GET as tvDetail } from '@/app/api/tv/[id]+api';
import { GET as tvCatalog } from '@/app/api/tv/catalog+api';
import { GET as tvNewReleases } from '@/app/api/tv/new-releases+api';
import { GET as moviesDiscover } from '@/app/api/movies/discover+api';
import { GET as moviesSearch } from '@/app/api/movies/search+api';
import { GET as peopleSearch } from '@/app/api/people/search+api';
import { GET as personDetail } from '@/app/api/people/[id]+api';
import { GET as companyDetail } from '@/app/api/companies/[id]+api';
import { GET as collectionDetail } from '@/app/api/collections/[id]+api';

function req(path: string) {
  return new Request(`https://example.test${path}`, { headers: { 'x-request-id': 'req-route' } });
}

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

it('returns 503 with retry metadata for TMDB outages instead of false 404/empty 200s', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const warns = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const outage = () => Promise.reject(new UpstreamError('tmdb', 'TMDB 503', 503));

  tmdb.getMovieDetail.mockImplementationOnce(outage);
  tmdb.getShow.mockImplementationOnce(outage);
  tmdb.getShows.mockImplementationOnce(outage);
  tmdb.getNewTvReleases.mockImplementationOnce(outage);
  tmdb.searchPeople.mockImplementationOnce(outage);
  tmdb.getPerson.mockImplementationOnce(outage);
  tmdb.getCompany.mockImplementationOnce(outage);
  collections.getCollection.mockImplementationOnce(outage);

  const responses = await Promise.all([
    movieDetail(req('/api/movies/42'), { id: '42' }),
    tvDetail(req('/api/tv/42'), { id: '42' }),
    tvCatalog(req('/api/tv/catalog')),
    tvNewReleases(req('/api/tv/new-releases')),
    peopleSearch(req('/api/people/search?query=dune')),
    personDetail(req('/api/people/42'), { id: '42' }),
    companyDetail(req('/api/companies/42'), { id: '42' }),
    collectionDetail(req('/api/collections/neo-noir'), { id: 'neo-noir' }),
  ]);

  for (const response of responses) {
    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('5');
    expect(await response.json()).toMatchObject({
      code: 'service_unavailable',
      requestId: 'req-route',
    });
  }
  expect(errors).toHaveBeenCalled();
  expect(warns).not.toHaveBeenCalled();
});

it('keeps confirmed upstream 404s distinct from outages', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  tmdb.getMovieDetail.mockResolvedValueOnce(null);
  expect((await movieDetail(req('/api/movies/404'), { id: '404' })).status).toBe(404);

  tmdb.getShow.mockResolvedValueOnce(null);
  expect((await tvDetail(req('/api/tv/404'), { id: '404' })).status).toBe(404);

  tmdb.getSeason.mockResolvedValueOnce(null);
  expect((await tvDetail(req('/api/tv/404?season=1'), { id: '404' })).status).toBe(404);

  tmdb.getPerson.mockResolvedValueOnce(null);
  expect((await personDetail(req('/api/people/404'), { id: '404' })).status).toBe(404);

  tmdb.getCompany.mockResolvedValueOnce(null);
  expect((await companyDetail(req('/api/companies/404'), { id: '404' })).status).toBe(404);

  collections.getCollection.mockResolvedValueOnce(null);
  expect((await collectionDetail(req('/api/collections/missing'), { id: 'missing' })).status).toBe(404);
});

it('validates search and discover pages instead of silently resetting or capping them', async () => {
  tmdb.discoverMovies.mockResolvedValue({
    page: 500,
    totalPages: 500,
    totalResults: 10000,
    results: [],
    source: 'tmdb',
  });
  for (const page of ['0', '501', '1.5', 'abc']) {
    expect((await moviesDiscover(req(`/api/movies/discover?page=${page}`))).status).toBe(400);
    expect((await moviesSearch(req(`/api/movies/search?query=dune&page=${page}`))).status).toBe(400);
  }
  expect(tmdb.discoverMovies).not.toHaveBeenCalled();

  search.searchCatalog.mockResolvedValueOnce({
    page: 1,
    totalPages: 1,
    totalResults: 1,
    results: [{
      id: 1,
      mediaType: 'movie',
      title: 'Dune',
      overview: '',
      posterPath: null,
      releaseDate: null,
      voteAverage: 8,
      voteCount: 100,
      genreIds: [],
      originalLanguage: 'en',
      popularity: 10,
    }],
    source: 'tmdb',
    fuzzy: false,
  });
  tmdb.searchMovies.mockResolvedValueOnce({
    page: 500,
    totalPages: 500,
    totalResults: 1,
    results: [],
    source: 'tmdb',
  });
  const page500 = await moviesSearch(req('/api/movies/search?query=dune&page=500'));
  expect(page500.status).toBe(200);
  expect(search.searchCatalog).toHaveBeenCalledWith('dune', 500);
  expect(tmdb.searchMovies).toHaveBeenCalledWith('dune', 500);
});

it('propagates later-page browse/search outages as 503 rather than offline page-one data', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const outage = () => Promise.reject(new UpstreamError('tmdb', 'TMDB 503', 503));

  tmdb.discoverMovies.mockImplementationOnce(outage);
  const discover = await moviesDiscover(req('/api/movies/discover?page=2&sort=popular'));
  expect(discover.status).toBe(503);
  expect((await discover.json()).code).toBe('service_unavailable');

  search.searchCatalog.mockImplementationOnce(outage);
  const searchResponse = await moviesSearch(req('/api/movies/search?query=dune&page=2'));
  expect(searchResponse.status).toBe(503);
  expect((await searchResponse.json()).code).toBe('service_unavailable');
  expect(errors).toHaveBeenCalled();
});
