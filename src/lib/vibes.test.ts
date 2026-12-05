import { describe, expect, it } from 'vitest';

import { readVibes, VIBES } from '@/lib/vibes';

describe('vibes', () => {
  it('keeps known labels, removes duplicates and caps at three', () => {
    expect(readVibes(['Cozy', 'Cozy', 'Tense', 'Unknown'])).toEqual(['Cozy', 'Tense']);
    expect(readVibes(['Feel-good', 'Funny', 'Heartfelt', 'Cozy'])).toEqual([
      'Feel-good',
      'Funny',
      'Heartfelt',
    ]);
  });

  it('returns an empty list for bad input', () => {
    expect(readVibes(null)).toEqual([]);
    expect(readVibes('Cozy')).toEqual([]);
    expect(readVibes(VIBES)).toHaveLength(3);
  });
});
