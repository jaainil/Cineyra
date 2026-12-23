import { GENRE_BY_ID } from '@/constants/genres';
import { INDUSTRY_BY_KEY } from '@/constants/industries';
import { languageLabel } from '@/constants/taste';
import type { MovieSummary, TasteProfile } from '@/types/movie';

/** Wide enough that unrelated words rarely share a slot. Vectors are never stored. */
export const EMBEDDING_DIM = 512;

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'is', 'are',
  'was', 'were', 'be', 'been', 'it', 'its', 'this', 'that', 'as', 'at', 'by', 'from',
  'his', 'her', 'their', 'our', 'you', 'your', 'we', 'they', 'he', 'she', 'but', 'not',
  'who', 'what', 'when', 'where', 'why', 'how', 'film', 'movie', 'story', 'one', 'two',
]);

function tokenize(text: string) {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .split(/\s+/)
    .filter((token) => (token.length > 2 || /[^\x00-\x7F]/.test(token)) && !STOPWORDS.has(token));
}

function hashToken(token: string) {
  let hash = 2166136261;
  for (let index = 0; index < token.length; index += 1) {
    hash ^= token.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Deterministic feature-hashed TF embedding, L2-normalised. */
export function embedText(text: string): number[] {
  const tokens = tokenize(text);
  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);

  // Bigrams capture phrases like "science fiction" and "time travel".
  for (let index = 0; index < tokens.length - 1; index += 1) {
    const bigram = `${tokens[index]}_${tokens[index + 1]}`;
    counts.set(bigram, (counts.get(bigram) ?? 0) + 0.5);
  }

  const vector = new Array<number>(EMBEDDING_DIM).fill(0);
  for (const [token, count] of counts) {
    const hash = hashToken(token);
    const index = hash % EMBEDDING_DIM;
    const sign = hash & 0x100 ? 1 : -1;
    vector[index] += sign * (1 + Math.log(count));
  }
  return normalizeVector(vector);
}

export function normalizeVector(vector: number[]) {
  const length = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return length ? vector.map((value) => value / length) : vector;
}

export function cosine(a: number[], b: number[]) {
  if (!a.length || a.length !== b.length) return 0;
  let sum = 0;
  for (let index = 0; index < a.length; index += 1) sum += a[index] * b[index];
  return sum;
}

export function blendVectors(a: number[], b: number[], weightA: number, weightB: number) {
  if (!a.length || a.length !== b.length) return a;
  const blended = a.map((value, index) => value * weightA + b[index] * weightB);
  return normalizeVector(blended);
}

export function weightedAverageVectors(
  items: { vector: number[]; weight: number }[]
) {
  const usable = items.filter((item) => item.vector.length > 0 && item.weight > 0);
  if (!usable.length) return null;
  const dimension = usable[0].vector.length;
  const sameDimension = usable.filter((item) => item.vector.length === dimension);
  const total = sameDimension.reduce((sum, item) => sum + item.weight, 0);
  if (!total) return null;
  const average = new Array<number>(dimension).fill(0);
  for (const item of sameDimension) {
    for (let index = 0; index < dimension; index += 1) {
      average[index] += item.vector[index] * (item.weight / total);
    }
  }
  return normalizeVector(average);
}

export function movieText(movie: MovieSummary) {
  const genres = movie.genreIds
    .map((id) => GENRE_BY_ID.get(id)?.name)
    .filter(Boolean)
    .join(' ');
  return [movie.title, movie.overview, genres, movie.originalLanguage]
    .filter(Boolean)
    .join(' ');
}

const movieVectors = new WeakMap<MovieSummary, number[]>();

export function embedMovie(movie: MovieSummary) {
  const cached = movieVectors.get(movie);
  if (cached) return cached;
  const vector = embedText(movieText(movie));
  movieVectors.set(movie, vector);
  return vector;
}

export function tasteText(preferences: TasteProfile) {
  return [
    ...preferences.industries.map((key) => INDUSTRY_BY_KEY.get(key)?.label),
    ...preferences.genres.map((genre) => genre.name),
    ...preferences.directors.map((director) => `${director.name} director`),
    ...preferences.moods,
    ...preferences.languages.map(languageLabel),
  ]
    .filter(Boolean)
    .join(' ');
}
