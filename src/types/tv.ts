import type {
  CastMember, CommunityStats, CrewMember, Genre, LibraryEntry, ProductionCompany, ProductionCountry,
  WatchProvider,
} from '@/types/movie';

export type Show = {
  id: number;
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
};

export type Season = {
  number: number;
  title: string;
  count: number;
  airDate: string | null;
  posterPath: string | null;
};

export type Creator = {
  id: number;
  name: string;
  profilePath: string | null;
};

export type Network = {
  id: number;
  name: string;
  logoPath: string | null;
  originCountry: string | null;
};

export type EpisodeInfo = {
  number: number;
  season: number;
  title: string;
  airDate: string | null;
  overview: string;
  stillPath: string | null;
};

export type ShowDetail = Show & {
  overview: string;
  backdropPath: string | null;
  voteAverage: number;
  voteCount: number;
  popularity: number;
  tagline: string | null;
  status: string;
  runtime: number;
  firstAirDate: string | null;
  lastAirDate: string | null;
  lastEpisodeToAir: EpisodeInfo | null;
  nextEpisodeToAir: EpisodeInfo | null;
  numberOfSeasons: number;
  numberOfEpisodes: number;
  episodeRunTime: number[];
  inProduction: boolean;
  networks: Network[];
  originCountry: string[];
  productionCountries: ProductionCountry[];
  genres: Genre[];
  seasons: Season[];
  cast: CastMember[];
  crew: CrewMember[];
  creators: Creator[];
  productionCompanies: ProductionCompany[];
  providers: WatchProvider[];
  streamingLink: string | null;
  /** Server only: where a provider's direct link comes from. */
  homepage?: string | null;
  wikidataId?: string | null;
  trailerKey: string | null;
  similar: Show[];
  community: CommunityStats | null;
};
export type Episode = {
  number: number;
  title: string;
  airDate: string | null;
  runtime: number | null;
};
export type ShowProgress = {
  shows: Show[];
  episodes: { showId: number; season: number; episode: number; watchedAt: string }[];
  /** Offset for the next page of episodes, or null when this is the last page. */
  nextOffset?: number | null;
};

export type EpisodeProgressUpdate = {
  showId: number;
  entry: LibraryEntry | null;
  /** Current logs for the episode or season addressed by the mutation. */
  episodes: ShowProgress['episodes'];
};

/** The freshest thing a series has to offer right now. */
export type TvReleaseKind =
  | 'series-premiere'
  | 'season-premiere'
  | 'new-episode'
  | 'upcoming-episode';

export type NewTvRelease = {
  id: number;
  title: string;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  /** The season premiere or episode date this entry is about. */
  releaseDate: string;
  voteAverage: number;
  voteCount: number;
  popularity: number;
  originalLanguage: string;
  originCountry: string[];
  seasonNumber: number;
  seasonTitle: string;
  episodeNumber: number | null;
  episodeTitle: string | null;
  kind: TvReleaseKind;
};

export type NewTvReleasesPayload = {
  releases: NewTvRelease[];
  country: string;
  source: 'tmdb' | 'offline';
};
