import { describe, expect, it } from 'vitest';

import {
  affinity,
  buildTasteProfile,
  consolidateSignals,
  type RawSignal,
} from '@/server/taste-dna';
import type { MovieSummary } from '@/types/movie';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const at = new Date(NOW - 10 * 86_400_000).toISOString();

const thriller: MovieSummary = {
  id: 7,
  mediaType: 'movie',
  title: 'Memories of Murder',
  overview: 'A slow-burn Korean crime investigation.',
  posterPath: '/poster.jpg',
  backdropPath: null,
  releaseDate: '2003-05-02',
  voteAverage: 8.1,
  voteCount: 5000,
  genreIds: [53, 80],
  originalLanguage: 'ko',
  popularity: 40,
};

function review(overrides: Partial<RawSignal> = {}): RawSignal {
  return {
    movie_id: thriller.id,
    source: 'review',
    status: null,
    rating: 9,
    favorite: false,
    verdict: 'perfection',
    vibes: ['Tense'],
    genre_ratings: { Thriller: 9 },
    at,
    ...overrides,
  };
}

describe('Taste DNA consolidation', () => {
  it('collapses correlated signals into one movie relationship', () => {
    const signals = consolidateSignals([
      {
        ...review(),
        source: 'library',
        status: 'watched',
        rating: 10,
        favorite: true,
        verdict: null,
        vibes: null,
        genre_ratings: null,
      },
      review({ rating: 10 }),
    ], { now: NOW });

    expect(signals).toHaveLength(1);
    expect(signals[0].score).toBeLessThanOrEqual(1);
    expect(signals[0].favorite).toBe(true);
    expect(signals[0].sources).toEqual(expect.arrayContaining(['library', 'review']));
  });

  it('lets a negative verdict override a high star rating', () => {
    const [signal] = consolidateSignals([
      review({ rating: 9, verdict: 'bakwaas' }),
    ], { now: NOW });
    expect(signal.score).toBeLessThan(0);
  });

  it('turns review feelings and genre execution into affinity', () => {
    const signals = consolidateSignals([review()], { now: NOW });
    const profile = buildTasteProfile({
      taste: null,
      signals,
      seeds: [{ movie: thriller, signal: signals[0] }],
      communityVibes: new Map([[thriller.id, new Map([['Tense', 8], ['Dark', 2]])]]),
      updatedAt: '2026-11-01T00:00:00.000Z',
    });

    expect(affinity(profile.genres, 53)).toBeGreaterThan(0.55);
    expect(affinity(profile.emotions, 'Tense')).toBeGreaterThan(0.55);
    expect(profile.dna.genres.slice(0, 2).map((bar) => bar.label)).toContain('Thriller');
    expect(profile.dna.emotions.some((bar) => bar.key === 'Tense')).toBe(true);
    expect(profile.dna.sampleSize).toBe(1);
  });

  it('keeps a negative genre profile separate from positive taste', () => {
    const signals = consolidateSignals([
      review({ rating: 2, verdict: 'bakwaas', vibes: ['Dark'], genre_ratings: { Thriller: 3 } }),
    ], { now: NOW });
    const profile = buildTasteProfile({
      taste: null,
      signals,
      seeds: [{ movie: thriller, signal: signals[0] }],
    });

    expect(affinity(profile.genres, 53)).toBeLessThanOrEqual(0.5);
    expect(affinity(profile.negativeGenres, 53)).toBeLessThan(0.5);
    expect(profile.dna.negativeGenres.length).toBeGreaterThan(0);
  });

  it('applies explicit recommendation feedback without double counting', () => {
    const signals = consolidateSignals([], {
      now: NOW,
      feedback: [{ movieId: thriller.id, action: 'less_like_this' }],
    });
    expect(signals).toHaveLength(1);
    expect(signals[0].score).toBeLessThan(0);
    expect(signals[0].sources).toContain('feedback');
  });
});
