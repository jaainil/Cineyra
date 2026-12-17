import { describe, expect, it } from 'vitest';

import {
  buildVibeSlices,
  highScoreShare,
  percentShares,
  ratingBins,
  ratingHeadline,
} from '@/lib/community-charts';

describe('percentShares', () => {
  it('returns zeros for an empty or all-zero set', () => {
    expect(percentShares([])).toEqual([]);
    expect(percentShares([0, 0, 0])).toEqual([0, 0, 0]);
  });

  it('always sums to 100 using largest remainders', () => {
    expect(percentShares([1, 1, 1])).toEqual([34, 33, 33]);
    expect(percentShares([2, 1, 1])).toEqual([50, 25, 25]);
    expect(percentShares([1, 2, 3])).toEqual([17, 33, 50]);
    const shares = percentShares([1, 1, 1, 1, 1, 1, 1]);
    expect(shares.reduce((sum, value) => sum + value, 0)).toBe(100);
  });
});

describe('ratingBins', () => {
  it('fills ten score bins when the distribution is missing or short', () => {
    const bins = ratingBins(undefined);
    expect(bins).toHaveLength(10);
    expect(bins.map((bin) => bin.score)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(bins.every((bin) => bin.count === 0 && bin.share === 0)).toBe(true);

    expect(ratingBins([0, 0, 1]).map((bin) => bin.count)).toEqual([0, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('ignores negative or non-numeric counts and computes shares', () => {
    const bins = ratingBins([0, 0, 0, 0, 0, 0, 0, 2, -3, 2]);
    expect(bins[7]).toMatchObject({ score: 8, count: 2, share: 50 });
    expect(bins[8]).toMatchObject({ score: 9, count: 0, share: 0 });
    expect(bins[9]).toMatchObject({ score: 10, count: 2, share: 50 });
  });
});

describe('highScoreShare', () => {
  it('returns the rounded share of ratings at or above the threshold', () => {
    expect(highScoreShare([0, 0, 0, 0, 1, 0, 0, 1, 2, 0])).toBe(75);
    expect(highScoreShare([0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toBe(0);
    expect(highScoreShare(undefined)).toBe(0);
  });
});

describe('buildVibeSlices', () => {
  it('ranks vibes and drops empty ones', () => {
    expect(
      buildVibeSlices([
        { label: 'Dark', count: 2 },
        { label: 'Cozy', count: 0 },
        { label: 'Tense', count: 5 },
      ])
    ).toEqual([
      { label: 'Tense', count: 5 },
      { label: 'Dark', count: 2 },
    ]);
  });

  it('rolls the tail into Other once past the named limit', () => {
    const vibes = [
      { label: 'A', count: 9 },
      { label: 'B', count: 8 },
      { label: 'C', count: 7 },
      { label: 'D', count: 6 },
      { label: 'E', count: 5 },
      { label: 'F', count: 4 },
      { label: 'G', count: 3 },
    ] as never;
    const slices = buildVibeSlices(vibes, 5);
    expect(slices).toHaveLength(6);
    expect(slices[5]).toEqual({ label: 'Other', count: 7 });
  });

  it('keeps six named vibes as-is when nothing would be rolled up', () => {
    const vibes = ['A', 'B', 'C', 'D', 'E', 'F'].map((label, index) => ({
      label,
      count: 6 - index,
    })) as never;
    expect(buildVibeSlices(vibes, 5)).toHaveLength(6);
    expect(buildVibeSlices(vibes, 5).some((slice) => slice.label === 'Other')).toBe(false);
  });
});

describe('ratingHeadline', () => {
  it('maps average scores to a short editorial line', () => {
    expect(ratingHeadline(9)).toBe('The room loved it');
    expect(ratingHeadline(7.5)).toBe('Worth your evening');
    expect(ratingHeadline(6)).toBe('A split room');
    expect(ratingHeadline(4.5)).toBe('Not for most');
    expect(ratingHeadline(2)).toBe('Mostly passed over');
    expect(ratingHeadline(0)).toBeNull();
  });
});
