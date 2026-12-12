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
  if (days === 1) return 'Tomorrow';
  if (days < 1) return 'Out now';
  return `In ${days} days`;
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
 * Badge colours for release countdowns. Upcoming releases stay in the brand
 * gold until the final week, then switch to red so the countdown reads urgent.
 * Flat colour only — the poster art carries the colour on these cards.
 */
export const COUNTDOWN_COLORS = {
  brand: '#E3B341',
  urgent: '#C63A22',
  new: '#D95336',
} as const satisfies Record<CountdownTone, string>;
