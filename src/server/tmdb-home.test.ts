import { afterEach, expect, it, vi } from 'vitest';
import { getHomeFeed } from '@/server/tmdb';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('does not present bundled films as regional releases when TMDB is unavailable', async () => {
  vi.stubEnv('TMDB_API_KEY', '');
  const home = await getHomeFeed('CA');
  expect(home).toMatchObject({ country: 'CA', source: 'offline', nowPlaying: [], upcoming: [] });
  expect(home.trending.length).toBeGreaterThan(0);
  expect(home.sections?.nowPlaying).toEqual({ status: 'unavailable' });
});

it('keeps successful empty lists and ages stale releases by country', async () => {
  vi.stubEnv('TMDB_API_KEY', 'fixture');
  const fetch = vi.fn(async (url: URL) => {
    if (url.pathname.endsWith('now_playing')) return Response.json({ results: [{ id: 1, title: 'Release' }] });
    return Response.json(url.pathname.endsWith('genre/movie/list') ? { genres: [] } : { results: [] });
  });
  vi.stubGlobal('fetch', fetch);
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  const live = await getHomeFeed('JP');
  expect(live.nowPlaying).toContainEqual(expect.objectContaining({ title: 'Release' }));
  expect(live.upcoming).toEqual([]);
  expect(live.sections?.upcoming).toEqual({ status: 'live' });

  clock.mockReturnValue(now + 6 * 60_000);
  fetch.mockImplementation(async () => Response.json({}, { status: 503 }));
  const stale = await getHomeFeed('JP');
  expect(stale.nowPlaying).toEqual(live.nowPlaying);
  expect(stale.sections?.nowPlaying).toEqual({ status: 'stale', fetchedAt: new Date(now).toISOString() });
  expect((await getHomeFeed('AU')).sections?.nowPlaying).toEqual({ status: 'unavailable' });

  clock.mockReturnValue(now + 25 * 60 * 60_000);
  expect((await getHomeFeed('JP')).sections?.nowPlaying).toEqual({ status: 'unavailable' });
});
