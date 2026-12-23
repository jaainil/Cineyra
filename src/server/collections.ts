import { DEFAULT_COUNTRY_CODE } from '@/constants/countries';
import { findMovies, getFilmSeries } from '@/server/tmdb';
import type { CollectionPreview, MovieSummary } from '@/types/movie';

type CollectionDef = {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  colors: [string, string];
  icon: string;
  params: Record<string, string | number>;
};

export const COLLECTIONS: CollectionDef[] = [
  {
    id: 'neo-noir',
    title: 'Neo-noir after dark',
    subtitle: 'Rain, neon and bad decisions.',
    description:
      'Crime films with wet streets, moral fog and a city that never quite lets you leave.',
    colors: ['#1E2A24', '#0B0A08'],
    icon: 'moon',
    params: {
      with_genres: '80|53',
      sort_by: 'vote_average.desc',
      'vote_count.gte': 500,
    },
  },
  {
    id: 'mind-benders',
    title: 'Mind-benders',
    subtitle: 'Films that rearrange your head.',
    description:
      'Reality is negotiable. Sci-fi, mystery and psychological puzzles worth a second watch.',
    colors: ['#33241A', '#0B0A08'],
    icon: 'sparkles',
    params: {
      with_genres: '878|9648',
      sort_by: 'vote_average.desc',
      'vote_count.gte': 1000,
    },
  },
  {
    id: 'ghibli',
    title: 'Studio Ghibli',
    subtitle: 'Hand-drawn worlds with huge hearts.',
    description:
      'Every Ghibli film in one warm, windswept place. Start anywhere, stay for the quiet.',
    colors: ['#1E3A2E', '#0B0A08'],
    icon: 'leaf',
    params: {
      with_companies: 10342,
      with_genres: '16',
      without_genres: '99',
      sort_by: 'vote_average.desc',
      'vote_count.gte': 50,
    },
  },
  {
    id: 'a24',
    title: 'A24 essentials',
    subtitle: 'The taste-makers.',
    description:
      'Unsettling, funny, tender and strange — the films that made a studio a personality.',
    colors: ['#3A1E24', '#0B0A08'],
    icon: 'aperture',
    params: {
      with_companies: 41077,
      without_genres: '99',
      sort_by: 'vote_average.desc',
      'vote_count.gte': 200,
    },
  },
  {
    id: 'indian-cinema',
    title: 'Indian cinema now',
    subtitle: 'Bollywood, indie and everything between.',
    description:
      'A living shelf of Hindi-language films the community keeps coming back to.',
    colors: ['#4A2A12', '#0B0A08'],
    icon: 'flame',
    params: {
      with_original_language: 'hi',
      sort_by: 'popularity.desc',
      'vote_count.gte': 100,
    },
  },
  {
    id: 'comfort',
    title: 'Comfort watches',
    subtitle: 'The cinematic equivalent of a blanket.',
    description:
      'Warm, funny, easy to love. For the nights when you need something kind.',
    colors: ['#3A2F12', '#0B0A08'],
    icon: 'sunny',
    params: {
      with_genres: '35|10751',
      sort_by: 'popularity.desc',
      'vote_count.gte': 1000,
    },
  },
  {
    id: 'best-2026',
    title: 'Best of 2026',
    subtitle: 'The year so far, ranked by the crowd.',
    description:
      'The 2026 releases with the strongest audience scores. Updated as the year unfolds.',
    colors: ['#17302E', '#0B0A08'],
    icon: 'trophy',
    params: {
      'primary_release_date.gte': '2026-01-01',
      'primary_release_date.lte': '2026-12-31',
      sort_by: 'vote_average.desc',
      'vote_count.gte': 100,
    },
  },
  {
    id: 'anime',
    title: 'Anime essentials',
    subtitle: 'Beyond the gateway series.',
    description:
      'Japanese animation with the highest scores on TMDB — films that earn their reputations.',
    colors: ['#2E1A1A', '#0B0A08'],
    icon: 'planet',
    params: {
      with_genres: '16',
      with_original_language: 'ja',
      sort_by: 'vote_average.desc',
      'vote_count.gte': 500,
    },
  },
];

function toPreview(
  def: CollectionDef,
  preview: MovieSummary[],
  count: number
): CollectionPreview {
  return {
    id: def.id,
    title: def.title,
    subtitle: def.subtitle,
    description: def.description,
    colors: def.colors,
    icon: def.icon,
    count,
    preview,
  };
}

export async function getCollections(
  country: string = DEFAULT_COUNTRY_CODE
): Promise<CollectionPreview[]> {
  const results = await Promise.all(
    COLLECTIONS.map(async (def) => {
      try {
        const data = await findMovies(def.params, 1, country);
        return toPreview(def, data.results.slice(0, 4), Math.min(data.totalResults, 40));
      } catch {
        return toPreview(def, [], 0);
      }
    })
  );
  return results;
}

/** Curated lists have word ids; a numeric id is a TMDB film series. */
export async function getCollection(id: string, country: string = DEFAULT_COUNTRY_CODE) {
  if (/^[1-9]\d{0,9}$/.test(id)) {
    const series = await getFilmSeries(Number(id));
    return series && {
      collection: {
        id,
        title: series.name,
        subtitle: '',
        description: series.overview,
        colors: ['#29272B', '#0C0C0D'] as [string, string],
        icon: 'film-outline',
        count: series.movies.length,
      },
      movies: series.movies,
    };
  }

  const def = COLLECTIONS.find((collection) => collection.id === id);
  if (!def) return null;

  const pages = await Promise.all([
    findMovies(def.params, 1, country),
    findMovies(def.params, 2, country),
  ]);
  const seen = new Set<number>();
  const movies = pages
    .flatMap((page) => page.results)
    .filter((movie) => {
      if (seen.has(movie.id)) return false;
      seen.add(movie.id);
      return true;
    });

  return {
    collection: {
      id: def.id,
      title: def.title,
      subtitle: def.subtitle,
      description: def.description,
      colors: def.colors,
      icon: def.icon,
    },
    movies,
  };
}
