import type { CommunityStats } from '@/types/movie';

export type RatingBin = { score: number; count: number; share: number };
export type VibeSlice = { label: string; count: number };

/**
 * Whole-number shares that add up to 100, using the largest-remainder method
 * so no category is lost to rounding.
 */
export function percentShares(values: number[]): number[] {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return values.map(() => 0);

  const exact = values.map((value) => (value / total) * 100);
  const shares = exact.map(Math.floor);
  let remainder = 100 - shares.reduce((sum, value) => sum + value, 0);

  const byFraction = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction);

  for (let step = 0; remainder > 0; step += 1) {
    shares[byFraction[step % byFraction.length].index] += 1;
    remainder -= 1;
  }

  return shares;
}

/** Ten score bins (1–10) with counts and whole-number shares. */
export function ratingBins(distribution?: readonly number[] | null): RatingBin[] {
  const counts = Array.from({ length: 10 }, (_, index) => {
    const value = Number(distribution?.[index] ?? 0);
    return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
  });
  const shares = percentShares(counts);
  return counts.map((count, index) => ({
    score: index + 1,
    count,
    share: shares[index],
  }));
}

/** Share of ratings at or above the threshold (default: 8 and up). */
export function highScoreShare(distribution?: readonly number[] | null, minimum = 8): number {
  const bins = ratingBins(distribution);
  const total = bins.reduce((sum, bin) => sum + bin.count, 0);
  if (!total) return 0;
  const high = bins
    .filter((bin) => bin.score >= minimum)
    .reduce((sum, bin) => sum + bin.count, 0);
  return Math.round((high / total) * 100);
}

/** Ranked vibes, rolling the tail into an "Other" bucket past the named limit. */
export function buildVibeSlices(
  vibes: CommunityStats['vibes'] | null | undefined,
  maxNamed = 5
): VibeSlice[] {
  const ranked = [...(vibes ?? [])]
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .map((item) => ({ label: item.label as string, count: item.count }));
  if (ranked.length <= maxNamed + 1) return ranked;
  return [
    ...ranked.slice(0, maxNamed),
    {
      label: 'Other',
      count: ranked.slice(maxNamed).reduce((sum, item) => sum + item.count, 0),
    },
  ];
}

export function ratingHeadline(average: number): string | null {
  if (!(average > 0)) return null;
  if (average >= 8.5) return 'The room loved it';
  if (average >= 7) return 'Worth your evening';
  if (average >= 5.5) return 'A split room';
  if (average >= 4) return 'Not for most';
  return 'Mostly passed over';
}
