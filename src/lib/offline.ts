import catalogJson from '@/data/catalog.json';

import { DEFAULT_COUNTRY_CODE } from '@/constants/countries';
import type { HomeFeed, MovieDetail, MovieSummary } from '@/types/movie';

type RawMovie = Record<string, any>;

function normalize(raw: RawMovie): MovieSummary {
  return {
    id: Number(raw.id),
    mediaType: 'movie',
    title: raw.title ?? 'Untitled',
    overview: raw.overview ?? '',
    posterPath: raw.poster_path ?? null,
    backdropPath: raw.backdrop_path ?? null,
    releaseDate: raw.release_date ?? null,
    voteAverage: Number(raw.vote_average ?? 0),
    voteCount: Number(raw.vote_count ?? 0),
    genreIds: Array.isArray(raw.genre_ids) ? raw.genre_ids.map(Number) : [],
    originalLanguage: raw.original_language ?? 'en',
    popularity: Number(raw.popularity ?? 0),
  };
}

export const offlineMovies = (catalogJson.movies as RawMovie[]).map(normalize);
const byId = new Map(offlineMovies.map((movie) => [movie.id, movie]));
const genres = catalogJson.genres;
const genreById = new Map(genres.map((genre) => [genre.id, genre.name]));
const ids = (list: number[]) =>
  list.map((id) => byId.get(id)).filter((movie): movie is MovieSummary => !!movie);

export const offlineHome: HomeFeed = {
  trending: ids(catalogJson.sections.trending),
  popular: ids(catalogJson.sections.popular),
  topRated: ids(catalogJson.sections.topRated),
  upcoming: [],
  nowPlaying: [],
  regional: [],
  country: DEFAULT_COUNTRY_CODE,
  genres,
  source: 'offline',
  sections: {
    trending: { status: 'offline' },
    popular: { status: 'offline' },
    topRated: { status: 'offline' },
    upcoming: { status: 'unavailable' },
    nowPlaying: { status: 'unavailable' },
    regional: { status: 'unavailable' },
    genres: { status: 'offline' },
  },
};

/** The home screen requires arrays for every rail; fall back per-field on malformed API data. */
export function resolveHomeFeed(feed: Partial<HomeFeed> | null | undefined): HomeFeed {
  if (!feed || !Array.isArray(feed.trending)) return offlineHome;
  return {
    ...offlineHome,
    ...feed,
    trending: feed.trending,
    popular: Array.isArray(feed.popular) ? feed.popular : offlineHome.popular,
    topRated: Array.isArray(feed.topRated) ? feed.topRated : offlineHome.topRated,
    upcoming: Array.isArray(feed.upcoming) ? feed.upcoming : [],
    nowPlaying: Array.isArray(feed.nowPlaying) ? feed.nowPlaying : [],
    regional: Array.isArray(feed.regional) ? feed.regional : [],
    genres: Array.isArray(feed.genres) ? feed.genres : offlineHome.genres,
    country: typeof feed.country === 'string' ? feed.country : offlineHome.country,
    source: feed.source === 'tmdb' ? 'tmdb' : 'offline',
    sections: feed.sections ?? offlineHome.sections,
  };
}

export function offlineDetail(id: number): MovieDetail | null {
  const movie = byId.get(id);
  if (!movie) return null;
  return {
    ...movie,
    runtime: 0,
    tagline: null,
    status: 'Released',
    genres: movie.genreIds
      .map((genreId) => ({ id: genreId, name: genreById.get(genreId) ?? '' }))
      .filter((genre) => genre.name),
    budget: 0,
    revenue: 0,
    productionCountries: [],
    originCountry: [],
    collection: null,
    cast: [],
    crew: [],
    productionCompanies: [],
    similar: offlineHome.popular.filter((item) => item.id !== id).slice(0, 10),
    providers: [],
    streamingLink: null,
    trailerKey: null,
  };
}

export function offlineSearch(query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return offlineHome.trending;
  return offlineMovies.filter(
    (movie) =>
      movie.title.toLowerCase().includes(needle) ||
      movie.overview.toLowerCase().includes(needle)
  );
}
