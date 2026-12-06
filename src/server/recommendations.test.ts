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
    expect(tmdb.getMovieSummary).toHaveBeenCalledWith(900_000);
    const checked = vi.mocked(data.getRecommendationExclusions).mock.calls[0][1];
    const ids = [feed.hero, ...feed.rails.flatMap((rail) => rail.movies), ...(feed.reserve ?? [])]
      .map((movie) => movie?.id);
    expect(feed.personalized).toBe(true);
    expect(feed.hero).not.toBeNull();
    expect(ids).not.toContain(checked[0]);
    expect(ids).not.toContain(checked[1]);
    expect(new Set(ids).size).toBe(ids.length);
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
});
