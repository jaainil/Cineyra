import type { MovieSummary, PublicFavorite } from '@/types/movie';

export function entryToMovie(entry: PublicFavorite): MovieSummary {
  return {
    id: entry.movieId,
    mediaType: entry.mediaType,
    title: entry.title,
    overview: '',
    posterPath: entry.posterPath,
    backdropPath: null,
    releaseDate: entry.releaseDate,
    voteAverage: 0,
    voteCount: 0,
    genreIds: [],
    originalLanguage: 'en',
    popularity: 0,
  };
}
