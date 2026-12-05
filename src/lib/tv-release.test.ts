import { describe, expect, it } from 'vitest';

import { pickTvRelease, tvReleaseBadge, tvReleaseNote } from '@/lib/tv-release';
import type { EpisodeInfo } from '@/types/tv';

function episode(
  season: number,
  number: number,
  airDate: string,
  title = `Episode ${number}`
): EpisodeInfo {
  return {
    number,
    season,
    title,
    airDate,
    overview: '',
    stillPath: null,
  };
}

describe('tv release window', () => {
  it('treats a new season drop as a season premiere', () => {
    const picked = pickTvRelease({
      seasons: [
        { number: 1, title: 'Season 1', airDate: '2020-03-05' },
        { number: 4, title: 'Season 4', airDate: '2025-06-24' },
        { number: 5, title: 'Season 5', airDate: '2026-12-03' },
      ],
      lastEpisodeToAir: episode(5, 8, '2026-12-03', 'Dil Dil Dil'),
      nextEpisodeToAir: null,
      today: '2026-12-05',
    });

    expect(picked).toMatchObject({
      kind: 'season-premiere',
      airDate: '2026-12-03',
      seasonNumber: 5,
      seasonTitle: 'Season 5',
      episodeNumber: null,
    });
  });

  it('falls back to a new episode for a long-running show', () => {
    const picked = pickTvRelease({
      seasons: [{ number: 1, title: 'Season 1', airDate: '2020-07-13' }],
      lastEpisodeToAir: episode(1, 2222, '2026-12-04'),
      nextEpisodeToAir: null,
      today: '2026-12-05',
    });

    expect(picked).toMatchObject({
      kind: 'new-episode',
      seasonNumber: 1,
      episodeNumber: 2222,
    });
  });

  it('shows an episode that has not aired yet', () => {
    const picked = pickTvRelease({
      seasons: [{ number: 3, title: 'Season 3', airDate: '2026-10-01' }],
      lastEpisodeToAir: episode(3, 5, '2026-11-01'),
      nextEpisodeToAir: episode(3, 6, '2026-12-08'),
      today: '2026-12-05',
    });

    expect(picked).toMatchObject({
      kind: 'upcoming-episode',
      airDate: '2026-12-08',
      episodeNumber: 6,
    });
  });

  it('ignores shows that have not released anything recently', () => {
    const picked = pickTvRelease({
      seasons: [{ number: 2, title: 'Season 2', airDate: '2025-05-01' }],
      lastEpisodeToAir: episode(2, 10, '2025-06-01'),
      nextEpisodeToAir: null,
      today: '2026-12-05',
    });

    expect(picked).toBeNull();
  });

  it('labels season and episode cards compactly', () => {
    expect(tvReleaseBadge({
      kind: 'season-premiere',
      seasonNumber: 5,
      episodeNumber: null,
    })).toBe('S5');
    expect(tvReleaseBadge({
      kind: 'new-episode',
      seasonNumber: 3,
      episodeNumber: 8,
    })).toBe('S3 E8');

    const note = tvReleaseNote(
      { kind: 'season-premiere', releaseDate: '2026-12-03' },
      '2026-12-05'
    );
    expect(note).toContain('New season');
    expect(note).toContain('3 Dec');
    expect(tvReleaseNote(
      { kind: 'season-premiere', releaseDate: '2026-12-18' },
      '2026-12-05'
    )).toContain('Season premiere');
  });
});
