/**
 * Builds the bundled offline catalog from TMDB.
 * Run: node --env-file=.env.local scripts/build-catalog.mjs
 */
import { writeFile } from 'node:fs/promises';

const key = process.env.TMDB_API_KEY;
if (!key) throw new Error('TMDB_API_KEY missing');

const base = 'https://api.themoviedb.org/3';

async function get(path, params = {}) {
  const url = new URL(base + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  url.searchParams.set('language', 'en-US');
  url.searchParams.set('api_key', key);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${path} -> ${res.status}`);
  return res.json();
}

const [trending, popular, topRated, upcoming, nowPlaying, genres] = await Promise.all([
  get('/trending/movie/day'),
  get('/movie/popular'),
  get('/movie/top_rated'),
  get('/movie/upcoming', { region: 'IN' }),
  get('/movie/now_playing', { region: 'IN' }),
  get('/genre/movie/list'),
]);

// Keep the bundled catalog useful for Indian users offline too: pull popular
// titles from the main Indian film industries and mix them into the rails.
const INDIAN_LANGUAGES = ['hi', 'ta', 'te', 'ml', 'kn', 'bn', 'mr', 'pa'];
const indianLists = await Promise.all(
  INDIAN_LANGUAGES.map((language) =>
    get('/discover/movie', {
      with_original_language: language,
      sort_by: 'popularity.desc',
      'vote_count.gte': 50,
      region: 'IN',
    })
  )
);

const indianPopular = indianLists
  .flatMap((list) => list.results)
  .sort((a, b) => b.popularity - a.popularity)
  .slice(0, 40);

const movies = new Map();
for (const list of [trending, popular, topRated, upcoming, nowPlaying, ...indianLists]) {
  for (const movie of list.results) {
    movies.set(movie.id, {
      id: movie.id,
      title: movie.title,
      overview: movie.overview,
      poster_path: movie.poster_path,
      backdrop_path: movie.backdrop_path,
      release_date: movie.release_date,
      vote_average: movie.vote_average,
      vote_count: movie.vote_count,
      genre_ids: movie.genre_ids,
      original_language: movie.original_language,
      popularity: movie.popularity,
    });
  }
}

const ids = (list) => list.results.map((m) => m.id);
const unique = (values) => [...new Set(values)];

const catalog = {
  generatedAt: new Date().toISOString(),
  genres: genres.genres,
  movies: [...movies.values()],
  sections: {
    trending: unique([...ids(trending), ...indianPopular.slice(0, 12).map((m) => m.id)]),
    popular: unique([...ids(popular), ...indianPopular.map((m) => m.id)]),
    topRated: ids(topRated),
    upcoming: ids(upcoming),
    nowPlaying: ids(nowPlaying),
  },
};

await writeFile(
  new URL('../src/data/catalog.json', import.meta.url),
  JSON.stringify(catalog, null, 2)
);
console.log(`Wrote ${catalog.movies.length} movies`);
