import { colors } from '@/constants/tokens';
import type { Verdict } from '@/lib/verdict';

/** Semantic verdict tones, tuned for the warm dark surfaces. */
export const VERDICT_COLORS: Record<Verdict, string> = {
  bakwaas: '#E07A66',
  time_pass: '#C9A882',
  go_for_it: colors.gold,
  perfection: '#93C59B',
};

/** Rank-based palette: the leading vibe always carries the gold accent. */
export const VIBE_COLORS = [
  colors.gold,
  '#D5987A',
  '#A5B895',
  '#9AAAC4',
  '#C29CAB',
  '#88B0AA',
] as const;
export const VIBE_OTHER_COLOR = '#8E877B';

export function colorWithAlpha(hex: string, alpha: number) {
  const value = hex.replace('#', '');
  const red = parseInt(value.slice(0, 2), 16);
  const green = parseInt(value.slice(2, 4), 16);
  const blue = parseInt(value.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}
