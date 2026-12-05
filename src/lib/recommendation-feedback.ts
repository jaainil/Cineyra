export const FEEDBACK_ACTIONS = [
  'more_like_this',
  'less_like_this',
  'already_watched',
  'not_interested',
] as const;

export type FeedbackAction = (typeof FEEDBACK_ACTIONS)[number];

export function readFeedbackAction(value: unknown): FeedbackAction | null {
  return typeof value === 'string' && (FEEDBACK_ACTIONS as readonly string[]).includes(value)
    ? (value as FeedbackAction)
    : null;
}

export const FEEDBACK_LABELS: { action: FeedbackAction; label: string; hint: string }[] = [
  { action: 'more_like_this', label: 'More like this', hint: 'Strengthen this direction' },
  { action: 'less_like_this', label: 'Less like this', hint: 'Show fewer films like this' },
  { action: 'already_watched', label: 'Already watched', hint: 'Remove it from recommendations' },
  { action: 'not_interested', label: 'Not interested', hint: 'Never recommend it again' },
];
