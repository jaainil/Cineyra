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
      communityVibes: new Map([[thriller.id, {
        counts: new Map([['Tense', 8], ['Dark', 2]]), reviewerCount: 8,
      }]]),
      updatedAt: '2026-11-01T00:00:00.000Z',
    });

    expect(affinity(profile.genres, 53)).toBeGreaterThan(0.55);
    expect(affinity(profile.emotions, 'Tense')).toBeGreaterThan(0.55);
    expect(profile.dna.genres.slice(0, 2).map((bar) => bar.label)).toContain('Thriller');
    expect(profile.dna.emotions.some((bar) => bar.key === 'Tense')).toBe(true);
    expect(profile.dna.emotions.some((bar) => bar.key === 'Dark')).toBe(false);
    expect(profile.dna.genres.find((bar) => bar.key === '53')?.count).toBe(1);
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
    expect(affinity(profile.emotions, 'Dark')).toBe(0.5);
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

  it('keeps the latest recommendation opinion separate from watched status', () => {
    const [signal] = consolidateSignals([], {
      now: NOW,
      feedback: [
        { movieId: thriller.id, action: 'not_interested', createdAt: '2026-11-01T00:00:00Z' },
        { movieId: thriller.id, action: 'already_watched', createdAt: '2026-11-30T00:00:00Z' },
        { movieId: thriller.id, action: 'more_like_this', createdAt: '2026-11-25T00:00:00Z' },
      ],
    });
    expect(signal.score).toBe(0.8);
    expect(signal.at).toBe('2026-11-25T00:00:00.000Z');
  });

  it('does not turn watched, saved, or Time pass films into positive taste signals', () => {
    const noOpinion = { ...review(), source: 'library' as const, verdict: null, rating: null, genre_ratings: null };
    const signals = consolidateSignals([
      { ...noOpinion, status: 'watched' },
      { ...noOpinion, movie_id: 8, status: 'watchlist' },
      { ...noOpinion, movie_id: 9, source: 'like' },
      review({ movie_id: 9, verdict: 'time_pass', genre_ratings: null }),
    ], { now: NOW });
    expect(signals).toEqual([]);
  });

  it('does not let onboarding and a recent weak like overturn a reviewed dislike', () => {
    const opinion = review({ verdict: 'bakwaas' });
    const like = review({ source: 'like', rating: null, verdict: null, at: new Date(NOW).toISOString() });
    for (const raw of [[opinion, like], [like, opinion]]) {
      const [signal] = consolidateSignals(raw, { now: NOW, starterMovieIds: [thriller.id] });
      expect(signal).toMatchObject({ score: -0.9, confidence: 0.9, ageDays: 10 });
    }
  });
});
