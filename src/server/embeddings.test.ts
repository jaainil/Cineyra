import { describe, expect, it } from 'vitest';

import { cosine, embedText, EMBEDDING_DIM, normalizeVector } from '@/server/embeddings';

describe('embeddings', () => {
  it('produces a normalised fixed-size vector', () => {
    const vector = embedText('science fiction space opera');
    expect(vector).toHaveLength(EMBEDDING_DIM);
    const length = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
    expect(length).toBeCloseTo(1, 6);
  });

  it('scores identical text at one', () => {
    const vector = embedText('slow-burn Korean thriller');
    expect(cosine(vector, vector)).toBeCloseTo(1, 6);
  });

  it('handles empty vectors without NaN', () => {
    expect(normalizeVector([])).toEqual([]);
    expect(cosine([], [])).toBe(0);
    expect(cosine([1, 2], [1])).toBe(0);
  });
});
