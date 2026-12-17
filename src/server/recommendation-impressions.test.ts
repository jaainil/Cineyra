import { afterEach, describe, expect, it } from 'vitest';

import {
  parseImpressionPayload,
  recordContextualImpressionReceipt,
  recordFeedImpressionReceipt,
  resetImpressionReceiptsForTests,
  validateImpressionsAgainstReceipt,
} from '@/server/recommendation-impressions';
import type { ContextualRecommendation, RecommendationFeed, RecommendationMovie } from '@/types/movie';

function movie(id: number): RecommendationMovie {
  return {
    id,
    mediaType: 'movie',
    title: `Movie ${id}`,
    overview: '',
    posterPath: null,
    backdropPath: null,
    releaseDate: null,
    voteAverage: 0,
    voteCount: 0,
    genreIds: [],
    originalLanguage: 'en',
    popularity: 0,
  };
}

function feed(overrides: Partial<RecommendationFeed> = {}): RecommendationFeed {
  return {
    personalized: true,
    modelVersion: 'v1-test',
    requestId: 'rec_abcdef123456',
    hero: movie(1),
    rails: [
      { key: 'for-you', title: 'For you', movies: [movie(1), movie(2), movie(3)] },
      { key: 'mood', title: 'Mood', movies: [movie(4), movie(5)] },
    ],
    reserve: [movie(6)],
    taste: null,
    tasteDna: null,
    ...overrides,
  } as RecommendationFeed;
}

afterEach(() => {
  resetImpressionReceiptsForTests();
});

describe('impression payload parsing', () => {
  it('rejects malformed bodies, unknown request ids and duplicate titles', () => {
    expect(parseImpressionPayload(null).ok).toBe(false);
    expect(parseImpressionPayload({ requestId: 'nope', modelVersion: 'v1', rails: [{ key: 'home:hero', movieIds: [1] }] }).ok).toBe(false);
    expect(parseImpressionPayload({ requestId: 'rec_abcdef123456', modelVersion: '', rails: [{ key: 'home:hero', movieIds: [1] }] }).ok).toBe(false);
    expect(parseImpressionPayload({ requestId: 'rec_abcdef123456', modelVersion: 'v1', rails: [] }).ok).toBe(false);
    expect(parseImpressionPayload({
      requestId: 'rec_abcdef123456',
      modelVersion: 'v1',
      rails: [{ key: 'home:hero', movieIds: [1] }, { key: 'home:hero', movieIds: [2] }],
    }).ok).toBe(false);
    expect(parseImpressionPayload({
      requestId: 'rec_abcdef123456',
      modelVersion: 'v1',
      rails: [{ key: 'home:hero', movieIds: [1] }, { key: 'home:mood', movieIds: [1] }],
    }).ok).toBe(false);
    expect(parseImpressionPayload({
      requestId: 'rec_abcdef123456',
      modelVersion: 'v1',
      rails: [{ key: 'home:hero', movieIds: [0] }],
    }).ok).toBe(false);
    expect(parseImpressionPayload({
      requestId: 'rec_abcdef123456',
      modelVersion: 'v1',
      rails: [{ key: 'home:hero', movieIds: Array.from({ length: 81 }, (_, i) => i + 1) }],
    }).ok).toBe(false);
  });

  it('accepts a bounded payload and maps rows in rail/position order', () => {
    const parsed = parseImpressionPayload({
      requestId: 'rec_abcdef123456',
      modelVersion: 'v1-test',
      rails: [{ key: 'home:hero', movieIds: [1] }, { key: 'home:mood', movieIds: [4, 5] }],
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.rails).toHaveLength(2);
    }
  });
});

describe('impression payload validation against issued receipts', () => {
  it('accepts ordered home rails and rejects reordered/foreign titles', async () => {
    const issued = feed();
    await recordFeedImpressionReceipt('user-1', issued);
    const { readImpressionReceipt } = await import('@/server/recommendation-impressions');
    const receipt = await readImpressionReceipt('user-1', issued.requestId);
    expect(receipt).not.toBeNull();

    const valid = validateImpressionsAgainstReceipt(receipt!, {
      requestId: issued.requestId,
      modelVersion: issued.modelVersion,
      rails: [
        { key: 'home:hero', movieIds: [1] },
        { key: 'home:mood', movieIds: [4, 5] },
      ],
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.value).toEqual([
        { movieId: 1, railKey: 'home:hero', position: 0, modelVersion: 'v1-test' },
        { movieId: 4, railKey: 'home:mood', position: 0, modelVersion: 'v1-test' },
        { movieId: 5, railKey: 'home:mood', position: 1, modelVersion: 'v1-test' },
      ]);
    }

    // Home cannot swap order inside a rail.
    expect(validateImpressionsAgainstReceipt(receipt!, {
      requestId: issued.requestId,
      modelVersion: issued.modelVersion,
      rails: [{ key: 'home:mood', movieIds: [5, 4] }],
    }).ok).toBe(false);

    // Or claim a title from another rail.
    expect(validateImpressionsAgainstReceipt(receipt!, {
      requestId: issued.requestId,
      modelVersion: issued.modelVersion,
      rails: [{ key: 'home:mood', movieIds: [1, 4] }],
    }).ok).toBe(false);

    // Hero must match the issued hero.
    expect(validateImpressionsAgainstReceipt(receipt!, {
      requestId: issued.requestId,
      modelVersion: issued.modelVersion,
      rails: [{ key: 'home:hero', movieIds: [2] }],
    }).ok).toBe(false);

    // Unknown rail / wrong model version.
    expect(validateImpressionsAgainstReceipt(receipt!, {
      requestId: issued.requestId,
      modelVersion: issued.modelVersion,
      rails: [{ key: 'home:unknown', movieIds: [4] }],
    }).ok).toBe(false);
    expect(validateImpressionsAgainstReceipt(receipt!, {
      requestId: issued.requestId,
      modelVersion: 'v2',
      rails: [{ key: 'home:hero', movieIds: [1] }],
    }).ok).toBe(false);
  });

  it('validates discover genre-filtered shelves as an ordered subset of the feed', async () => {
    const issued = feed();
    await recordFeedImpressionReceipt('user-2', issued);
    const { readImpressionReceipt } = await import('@/server/recommendation-impressions');
    const receipt = await readImpressionReceipt('user-2', issued.requestId);

    // Discover may show a filtered synthetic for-you rail in feed order.
    const filtered = validateImpressionsAgainstReceipt(receipt!, {
      requestId: issued.requestId,
      modelVersion: issued.modelVersion,
      rails: [
        { key: 'discover:hero', movieIds: [2] },
        { key: 'discover:for-you', movieIds: [3, 5] },
      ],
    });
    expect(filtered.ok).toBe(true);

    // But it cannot reorder or use a different rail name.
    expect(validateImpressionsAgainstReceipt(receipt!, {
      requestId: issued.requestId,
      modelVersion: issued.modelVersion,
      rails: [{ key: 'discover:for-you', movieIds: [5, 3] }],
    }).ok).toBe(false);
    expect(validateImpressionsAgainstReceipt(receipt!, {
      requestId: issued.requestId,
      modelVersion: issued.modelVersion,
      rails: [{ key: 'discover:mood', movieIds: [4] }],
    }).ok).toBe(false);
  });

  it('validates contextual impressions strictly against the issued lineup', async () => {
    const contextual = {
      requestId: 'rec_contextual123',
      modelVersion: 'v1-test',
      items: [movie(10), movie(11), movie(12)],
      context: {},
      tasteDna: null,
    } as unknown as ContextualRecommendation;
    await recordContextualImpressionReceipt('user-3', contextual);
    const { readImpressionReceipt } = await import('@/server/recommendation-impressions');
    const receipt = await readImpressionReceipt('user-3', contextual.requestId);

    expect(validateImpressionsAgainstReceipt(receipt!, {
      requestId: contextual.requestId,
      modelVersion: contextual.modelVersion,
      rails: [{ key: 'for-you:contextual', movieIds: [10, 11] }],
    }).ok).toBe(true);

    expect(validateImpressionsAgainstReceipt(receipt!, {
      requestId: contextual.requestId,
      modelVersion: contextual.modelVersion,
      rails: [{ key: 'for-you:contextual', movieIds: [11, 10] }],
    }).ok).toBe(false);

    expect(validateImpressionsAgainstReceipt(receipt!, {
      requestId: contextual.requestId,
      modelVersion: contextual.modelVersion,
      rails: [{ key: 'home:hero', movieIds: [10] }],
    }).ok).toBe(false);
  });
});
