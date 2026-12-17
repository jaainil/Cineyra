import { describe, expect, it } from 'vitest';

import {
  parseBoundedInt,
  readAvatarUrl,
  readBoundedInt,
  readMediaType,
  readPosterPath,
  readReleaseDate,
  readTitle,
  readWatchDate,
} from '@/server/validation';

describe('request validation', () => {
  it('accepts only relative TMDB poster paths', () => {
    expect(readPosterPath('/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg')).toBe(
      '/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg'
    );
    expect(readPosterPath('https://evil.example/x.jpg')).toBeNull();
    expect(readPosterPath('/x/../../etc/passwd')).toBeNull();
    expect(readPosterPath('//evil.example/x.jpg')).toBeNull();
    expect(readPosterPath('/x/../y.jpg')).toBeNull();
    expect(readPosterPath('/x\\y.jpg')).toBeNull();
    expect(readPosterPath('x'.repeat(300))).toBeNull();
  });

  it('accepts real calendar dates only', () => {
    expect(readReleaseDate('2024-02-29')).toBe('2024-02-29');
    expect(readReleaseDate('2024-02-30')).toBeNull();
    expect(readReleaseDate('2024-2-1')).toBeNull();
  });

  it('accepts UTC+14 watch dates but never stores a future timestamp', () => {
    const now = new Date('2026-12-16T20:00:00.000Z');
    expect(readWatchDate('2026-12-17', now)).toEqual({
      date: '2026-12-17',
      watchedAt: '2026-12-16T20:00:00.000Z',
    });
    expect(readWatchDate('2026-12-15', now)).toEqual({
      date: '2026-12-15',
      watchedAt: '2026-12-15T12:00:00.000Z',
    });
    expect(readWatchDate('2026-12-18', now)).toBeNull();
    expect(readWatchDate('2026-02-30', now)).toBeNull();
    expect(readWatchDate('', now)).toBeNull();
  });

  it('allows only https avatars', () => {
    expect(readAvatarUrl('https://cdn.example/avatar.png')).toBe(
      'https://cdn.example/avatar.png'
    );
    expect(readAvatarUrl('javascript:alert(1)')).toBeNull();
    expect(readAvatarUrl('data:image/png;base64,abc')).toBeNull();
    expect(readAvatarUrl('https://user:pass@cdn.example/avatar.png')).toBeNull();
    expect(readAvatarUrl('https://127.0.0.1/avatar.png')).toBeNull();
    expect(readAvatarUrl('https://[::1]/avatar.png')).toBeNull();
    expect(readAvatarUrl('https://localhost/avatar.png')).toBeNull();
    expect(readAvatarUrl('https://router.local/avatar.png')).toBeNull();
    expect(readAvatarUrl('http://cdn.example/avatar.png')).toBeNull();
  });

  it('clamps legacy bounded parsing but rejects out-of-range strict values', () => {
    expect(parseBoundedInt('999', 1, 200)).toBe(200);
    expect(parseBoundedInt('0', 1, 200)).toBe(1);
    expect(parseBoundedInt('abc', 1, 200)).toBeNull();

    expect(readBoundedInt('500', 1, 500)).toBe(500);
    for (const invalid of ['0', '501', '1.5', 'abc', '', null, undefined, '1e3']) {
      expect(readBoundedInt(invalid, 1, 500)).toBeNull();
    }
  });

  it('normalises media types and titles', () => {
    expect(readMediaType('tv')).toBe('tv');
    expect(readMediaType(undefined)).toBe('movie');
    expect(readMediaType('show')).toBeNull();
    expect(readTitle('  Dune  ')).toBe('Dune');
    expect(readTitle('   ')).toBeNull();
    expect(readTitle('x'.repeat(400))).toHaveLength(300);
  });
});
