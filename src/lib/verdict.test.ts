import { describe, expect, it } from 'vitest';

import { readVerdict, verdictMeta, VERDICTS } from '@/lib/verdict';

describe('verdict', () => {
  it('accepts only known verdict ids', () => {
    expect(readVerdict('perfection')).toBe('perfection');
    expect(readVerdict('go_for_it')).toBe('go_for_it');
    expect(readVerdict('amazing')).toBeNull();
    expect(readVerdict(null)).toBeNull();
  });

  it('falls back to the first verdict for metadata', () => {
    expect(verdictMeta('go_for_it').label).toBe('Go For It');
    expect(verdictMeta('unknown' as never)).toBe(VERDICTS[0]);
  });
});
