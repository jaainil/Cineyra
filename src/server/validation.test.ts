import { describe, expect, it } from 'vitest';

import {
  readAvatarUrl,
  readMediaType,
  readPosterPath,
  readReleaseDate,
  readTitle,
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

  it('normalises media types and titles', () => {
    expect(readMediaType('tv')).toBe('tv');
    expect(readMediaType(undefined)).toBe('movie');
    expect(readMediaType('show')).toBeNull();
    expect(readTitle('  Dune  ')).toBe('Dune');
    expect(readTitle('   ')).toBeNull();
    expect(readTitle('x'.repeat(400))).toHaveLength(300);
  });
});
