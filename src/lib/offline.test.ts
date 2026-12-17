import { describe, expect, it } from 'vitest';

import { offlineHome, resolveHomeFeed } from '@/lib/offline';

describe('resolveHomeFeed', () => {
  it('falls back to the offline catalog when the API payload is malformed', () => {
    expect(resolveHomeFeed(null)).toBe(offlineHome);
    expect(resolveHomeFeed({})).toBe(offlineHome);
    expect(resolveHomeFeed({ trending: undefined })).toBe(offlineHome);
  });

  it('keeps a valid feed and fills any missing rails from the offline catalog', () => {
    const trending = offlineHome.trending.slice(0, 2);
    const resolved = resolveHomeFeed({
      trending,
      country: 'IN',
      source: 'tmdb',
    });
    expect(resolved.trending).toBe(trending);
    expect(resolved.popular).toBe(offlineHome.popular);
    expect(resolved.topRated).toBe(offlineHome.topRated);
    expect(resolved.genres).toBe(offlineHome.genres);
    expect(resolved.upcoming).toEqual([]);
    expect(resolved.country).toBe('IN');
    expect(resolved.source).toBe('tmdb');
    expect(resolved.sections).toEqual(offlineHome.sections);
  });
});
