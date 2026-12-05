import type { EpisodeInfo, Season, TvReleaseKind } from '@/types/tv';

const DAY_MS = 86_400_000;
const DEFAULT_LOOKBACK_DAYS = 21;
const DEFAULT_LOOKAHEAD_DAYS = 14;

export type TvReleasePick = {
  kind: TvReleaseKind;
  airDate: string;
  seasonNumber: number;
  seasonTitle: string;
  episodeNumber: number | null;
  episodeTitle: string | null;
};

function shiftDate(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return dateKey;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function seasonTitle(seasons: Pick<Season, 'number' | 'title'>[], number: number) {
  return seasons.find((season) => season.number === number)?.title || `Season ${number}`;
}

/**
 * Chooses the most relevant recent/upcoming release for a series: a new
 * season, a new episode, or an episode arriving within the next two weeks.
 * A season premiere wins so a whole season dropping today reads as "S5",
 * not as its eighth episode.
 */
export function pickTvRelease(input: {
  seasons: Pick<Season, 'number' | 'title' | 'airDate'>[];
  lastEpisodeToAir: EpisodeInfo | null;
  nextEpisodeToAir: EpisodeInfo | null;
  today: string;
  lookbackDays?: number;
  lookaheadDays?: number;
}): TvReleasePick | null {
  const from = shiftDate(input.today, -(input.lookbackDays ?? DEFAULT_LOOKBACK_DAYS));
  const to = shiftDate(input.today, input.lookaheadDays ?? DEFAULT_LOOKAHEAD_DAYS);

  const latestSeason = input.seasons
    .filter((season) => season.number > 0 && !!season.airDate)
    .sort((a, b) => b.number - a.number)[0];

  if (latestSeason?.airDate && latestSeason.airDate >= from && latestSeason.airDate <= to) {
    return {
      kind: latestSeason.number === 1 ? 'series-premiere' : 'season-premiere',
      airDate: latestSeason.airDate,
      seasonNumber: latestSeason.number,
      seasonTitle: latestSeason.title || `Season ${latestSeason.number}`,
      episodeNumber: null,
      episodeTitle: null,
    };
  }

  const last = input.lastEpisodeToAir;
  if (last?.airDate && last.airDate >= from && last.airDate <= input.today) {
    return {
      kind: 'new-episode',
      airDate: last.airDate,
      seasonNumber: last.season,
      seasonTitle: seasonTitle(input.seasons, last.season),
      episodeNumber: last.number,
      episodeTitle: last.title || null,
    };
  }

  const next = input.nextEpisodeToAir;
  if (next?.airDate && next.airDate >= input.today && next.airDate <= to) {
    return {
      kind: 'upcoming-episode',
      airDate: next.airDate,
      seasonNumber: next.season,
      seasonTitle: seasonTitle(input.seasons, next.season),
      episodeNumber: next.number,
      episodeTitle: next.title || null,
    };
  }

  return null;
}

export function tvReleaseBadge(release: {
  kind: TvReleaseKind;
  seasonNumber: number;
  episodeNumber: number | null;
}) {
  if (release.kind === 'series-premiere') return 'NEW';
  if (release.kind === 'season-premiere') return `S${release.seasonNumber}`;
  return release.episodeNumber
    ? `S${release.seasonNumber} E${release.episodeNumber}`
    : `S${release.seasonNumber}`;
}

function shortAirDate(value: string) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/** The one-line note shown under a "New seasons & episodes" card. */
export function tvReleaseNote(
  release: {
    kind: TvReleaseKind;
    releaseDate: string;
  },
  today = new Date().toISOString().slice(0, 10)
) {
  const when = shortAirDate(release.releaseDate);
  const upcoming = release.releaseDate > today;
  switch (release.kind) {
    case 'series-premiere':
      return `${upcoming ? 'Series premiere' : 'New series'} · ${when}`;
    case 'season-premiere':
      return `${upcoming ? 'Season premiere' : 'New season'} · ${when}`;
    case 'upcoming-episode':
      return `Next episode · ${when}`;
    default:
      return `New episode · ${when}`;
  }
}

export function daysFromToday(dateKey: string, today: string) {
  const then = new Date(`${dateKey}T00:00:00Z`).getTime();
  const now = new Date(`${today}T00:00:00Z`).getTime();
  if (!Number.isFinite(then) || !Number.isFinite(now)) return 0;
  return Math.round((then - now) / DAY_MS);
}
