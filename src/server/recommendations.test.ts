import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GENRE_BY_ID } from '@/constants/genres';
import * as data from '@/server/recommendation-data';
import { getContextualRecommendations, getPersonalizedRecommendations } from '@/server/recommendations';
import { readRecommendationContext } from '@/server/recommendation-types';
import * as tmdb from '@/server/tmdb';
import type { MovieSummary, TasteProfile } from '@/types/movie';

vi.mock('@/server/recommendation-data');
vi.mock('@/server/tmdb');

const taste: TasteProfile = {
  country: 'IN', genres: [GENRE_BY_ID.get(53)!], languages: ['ko'],
  industries: [], moods: [], directors: [], discoveryLevel: 25,
  onboardingCompleted: true, updatedAt: '2026-12-01T00:00:00Z',
};

function candidate(id: number, genre: number): MovieSummary {
  return {
    id, mediaType: 'movie', title: `Movie ${id}`, genreIds: [genre],
    overview: '', posterPath: '/poster.jpg', backdropPath: null, releaseDate: '2024-01-01',
    voteAverage: 8, voteCount: 2000, popularity: 40, originalLanguage: 'en',
  };
}

beforeEach(() => {
  vi.mocked(data.getRecommendationInputs).mockResolvedValue({
    taste, signals: [], feedback: [], watchlist: [], starterMovieIds: [], starterAt: undefined,
  });
  vi.mocked(data.getCommunityFeatures).mockResolvedValue({ moods: new Map(), craft: new Map() });
  vi.mocked(data.getRecommendationExclusions).mockResolvedValue({ excluded: new Set(), saved: new Set() });
  vi.mocked(data.getRecentExposure).mockResolvedValue(new Map());
  vi.mocked(tmdb.discoverMoviePool).mockResolvedValue([]);
  vi.mocked(tmdb.getTrendingMoviePool).mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('recommendation pipeline', () => {
  it('serves a deduplicated offline lineup after the TMDB deadline and removes exclusions', async () => {
    vi.useFakeTimers();
    vi.mocked(data.getRecommendationInputs).mockResolvedValue({
      taste, signals: [], feedback: [], watchlist: [], starterMovieIds: [900_000], starterAt: undefined,
    });
    vi.mocked(tmdb.getMovieSummary).mockImplementation(() => new Promise(() => {}));
    vi.mocked(tmdb.discoverMoviePool).mockImplementation(() => new Promise(() => {}));
    vi.mocked(data.getRecommendationExclusions).mockImplementation(async (_, ids) => ({
      excluded: new Set(ids.slice(0, 1)),
      saved: new Set(ids.slice(1, 2)),
    }));

    const result = getPersonalizedRecommendations('viewer');
    await vi.advanceTimersByTimeAsync(3500);
    const feed = await result;
    expect(tmdb.getMovieSummary).toHaveBeenCalledWith(900_000, expect.any(AbortSignal));
    const seedSignal = vi.mocked(tmdb.getMovieSummary).mock.calls[0]?.[1] as AbortSignal;
    expect(seedSignal.aborted).toBe(true);

    // Remote candidate pool reads receive a deadline signal too, so pending
    // TMDB requests are cancelled rather than left running after the feed returns.
    const poolSignals = vi.mocked(tmdb.discoverMoviePool).mock.calls
      .map((call) => call[3])
      .filter((signal): signal is AbortSignal => signal instanceof AbortSignal);
    expect(poolSignals.length).toBeGreaterThan(0);
    expect(poolSignals.every((signal) => signal.aborted)).toBe(true);

    const checked = vi.mocked(data.getRecommendationExclusions).mock.calls[0][1];
    const ids = [feed.hero, ...feed.rails.flatMap((rail) => rail.movies), ...(feed.reserve ?? [])]
      .map((movie) => movie?.id);
    expect(feed.personalized).toBe(true);
    expect(feed.hero).not.toBeNull();
    expect(ids).not.toContain(checked[0]);
    expect(ids).not.toContain(checked[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('settles at the deadline even when every remote pool and queued waiter is stuck', async () => {
    vi.useFakeTimers();
    vi.mocked(data.getRecommendationInputs).mockResolvedValue({
      taste: {
        ...taste,
        genres: [1, 2, 3, 4, 5].map((id) => ({ id, name: `Genre ${id}`, count: 2 })) as TasteProfile['genres'],
        languages: ['ko', 'ja', 'fr', 'es'],
        industries: ['bollywood', 'korean', 'japanese', 'french'],
        directors: [1, 2, 3].map((id) => ({ id, name: `Director ${id}`, profilePath: null })),
        moods: ['Funny'],
      },
      signals: [],
      feedback: [],
      watchlist: [],
      starterMovieIds: [900_010],
      starterAt: undefined,
    });
    vi.mocked(tmdb.getMovieSummary).mockImplementation(() => new Promise(() => {}));
    vi.mocked(tmdb.discoverMoviePool).mockImplementation(() => new Promise(() => {}));
    vi.mocked(tmdb.getTrendingMoviePool).mockImplementation(() => new Promise(() => {}));

    let settled = false;
    const result = getPersonalizedRecommendations('viewer').then((feed) => {
      settled = true;
      return feed;
    });
    // Still waiting before the deadline fires.
    await vi.advanceTimersByTimeAsync(3499);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const feed = await result;
    expect(settled).toBe(true);
    expect(feed.personalized).toBe(true);
    expect(feed.hero).not.toBeNull();
  });

  it('applies duration to every remote pool and gives a reason only for the mood that matched', async () => {
    const comedy = candidate(900_001, 35);
    const war = candidate(900_002, 10752);
    vi.mocked(tmdb.discoverMoviePool).mockResolvedValue([war, comedy]);

    const result = await getContextualRecommendations('viewer', readRecommendationContext({
      moods: ['Funny'], maxRuntime: 105, exploration: null,
    }));
    expect(result.context.exploration).toBe(25);
    expect(result.items.map((item) => item.id)).toEqual([comedy.id, war.id]);
    expect(result.items[0].reason).toContain('funny');
    expect(result.items[1].reason).not.toContain('funny');
    expect(tmdb.getTrendingMoviePool).not.toHaveBeenCalled();
    for (const [filters] of vi.mocked(tmdb.discoverMoviePool).mock.calls) {
      expect(filters).toMatchObject({ 'with_runtime.gte': 1, 'with_runtime.lte': 105 });
    }
    const genreCalls = vi.mocked(tmdb.discoverMoviePool).mock.calls.filter(([filters]) =>
      filters.with_genres === 53 && !filters.with_original_language
    );
    expect(genreCalls).toHaveLength(1);
  });

  function lineup(feed: Awaited<ReturnType<typeof getPersonalizedRecommendations>>) {
    return [feed.hero, ...feed.rails.flatMap((rail) => rail.movies), ...(feed.reserve ?? [])]
      .map((movie) => movie?.id);
  }

  it('demotes titles that keep being shown and ignored', async () => {
    const pool = [candidate(900_011, 53), candidate(900_012, 53)];
    vi.mocked(tmdb.discoverMoviePool).mockResolvedValue(pool);
    const fresh = lineup(await getPersonalizedRecommendations('viewer'));
    expect(fresh.indexOf(900_011)).toBeLessThan(fresh.indexOf(900_012));

    vi.mocked(data.getRecentExposure).mockResolvedValue(new Map([[900_011, 6]]));
    const tired = lineup(await getPersonalizedRecommendations('viewer'));
    expect(tired).toContain(900_012);
    const position = tired.indexOf(900_011);
    expect(position === -1 || position > tired.indexOf(900_012)).toBe(true);
  });

  it('still answers when exposure history is unavailable', async () => {
    vi.mocked(data.getRecentExposure).mockRejectedValue(new Error('database unavailable'));
    expect((await getPersonalizedRecommendations('viewer')).personalized).toBe(true);
  });

  it('ranks a film several liked films agree on above a single match', async () => {
    const at = new Date().toISOString();
    const liked = [900_021, 900_022, 900_023];
    vi.mocked(data.getRecommendationInputs).mockResolvedValue({
      taste, feedback: [], watchlist: [], starterMovieIds: [], starterAt: undefined,
      signals: liked.map((movie_id) => ({
        movie_id, source: 'library' as const, status: 'watched' as const, rating: 8, favorite: false,
        verdict: null, vibes: null, genre_ratings: null, at,
      })),
    });
    vi.mocked(tmdb.getMovieSummary).mockImplementation(async (id) => candidate(id, 18));
    const single = candidate(900_031, 18);
    const agreed = candidate(900_032, 18);
    vi.mocked(tmdb.getMovieRecommendationPool).mockImplementation(async (id) =>
      id === liked[0] ? [single, agreed] : [agreed]);

    const ids = lineup(await getPersonalizedRecommendations('viewer'));
    expect(ids).toContain(agreed.id);
    const position = ids.indexOf(single.id);
    expect(position === -1 || position > ids.indexOf(agreed.id)).toBe(true);
  });

  it('never recommends a film that is not out yet', async () => {
    const upcoming = { ...candidate(900_041, 53), releaseDate: '9999-01-01', voteAverage: 10 };
    vi.mocked(tmdb.discoverMoviePool).mockResolvedValue([upcoming, candidate(900_042, 53)]);
    const ids = lineup(await getPersonalizedRecommendations('viewer'));
    expect(ids).toContain(900_042);
    expect(ids).not.toContain(upcoming.id);
  });
});
