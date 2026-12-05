export const VIBES = [
  'Feel-good', 'Funny', 'Heartfelt', 'Cozy', 'Tense', 'Dark',
  'Offbeat', 'Thought-provoking', 'Slow-burn', 'Exciting', 'Nostalgic', 'Dreamlike',
] as const;

export type Vibe = (typeof VIBES)[number];

export function readVibes(value: unknown): Vibe[] {
  if (!Array.isArray(value)) return [];
  return VIBES.filter((vibe) => value.includes(vibe)).slice(0, 3);
}
