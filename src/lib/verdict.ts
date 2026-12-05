export const VERDICTS = [
  { id: 'bakwaas', label: 'Bakwaas', icon: 'close-circle-outline', hint: 'Not worth it' },
  { id: 'time_pass', label: 'Time Pass', icon: 'time-outline', hint: 'One-time watch' },
  { id: 'go_for_it', label: 'Go For It', icon: 'flame-outline', hint: 'Worth the ticket' },
  { id: 'perfection', label: 'Perfection', icon: 'sparkles', hint: 'Instant classic' },
] as const;

export type Verdict = (typeof VERDICTS)[number]['id'];

const IDS = VERDICTS.map((verdict) => verdict.id) as string[];

export function readVerdict(value: unknown): Verdict | null {
  if (typeof value !== 'string') return null;
  return IDS.includes(value) ? (value as Verdict) : null;
}

export function verdictMeta(verdict: Verdict) {
  return VERDICTS.find((item) => item.id === verdict) ?? VERDICTS[0];
}
