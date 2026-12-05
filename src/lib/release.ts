export type ReleaseStatus = {
  kind: 'upcoming' | 'new' | 'released';
  days: number | null;
};

export function getReleaseStatus(date: string | null | undefined): ReleaseStatus {
  if (!date) return { kind: 'released', days: null };

  const release = new Date(`${date}T00:00:00`);
  if (Number.isNaN(release.getTime())) return { kind: 'released', days: null };

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((release.getTime() - today.getTime()) / 86_400_000);

  if (days > 0) return { kind: 'upcoming', days };
  if (days >= -21) return { kind: 'new', days };
  return { kind: 'released', days };
}

export function countdownLabel(days: number) {
  if (days === 1) return 'IN 1 DAY';
  if (days < 1) return 'OUT NOW';
  return `IN ${days} DAYS`;
}

/** Releases this close get the urgent red treatment instead of brand gold. */
export const URGENT_RELEASE_DAYS = 7;

export type CountdownTone = 'brand' | 'urgent' | 'new';

export function countdownTone(status: ReleaseStatus): CountdownTone {
  if (status.kind === 'new') return 'new';
  if (status.kind === 'upcoming' && status.days !== null && status.days <= URGENT_RELEASE_DAYS) {
    return 'urgent';
  }
  return 'brand';
}

/**
 * Badge gradients for release countdowns. Upcoming releases stay in the brand
 * gold until the final week, then switch to red so the countdown feels urgent.
 */
export const COUNTDOWN_GRADIENTS = {
  brand: ['#FFD87A', '#B98A2E'],
  urgent: ['#FF7268', '#B3261E'],
  new: ['#E4573D', '#E9B64C'],
} as const satisfies Record<CountdownTone, readonly [string, string]>;
