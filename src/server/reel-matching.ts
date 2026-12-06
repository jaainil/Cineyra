import { ticketSearchTitle } from '@/lib/ticket';
import type { MovieSummary } from '@/types/movie';

type DetectedTitle = { title: string; year?: number };

function titleKey(title: string) {
  return ticketSearchTitle(title).normalize('NFKD').toLowerCase()
    .replace(/\p{M}/gu, '').replace(/&/g, 'and').replace(/[^\p{L}\p{N}]/gu, '');
}

export function readReelTitles(titles: unknown[]): DetectedTitle[] {
  const unique = new Map<string, DetectedTitle>();
  const titlesWithYear = new Set<string>();
  for (const item of titles.slice(0, 20)) {
    if (!item || typeof item !== 'object' || !('title' in item) || typeof item.title !== 'string') continue;
    const raw = item.title.trim().slice(0, 180);
    const suffix = raw.match(/\s+\(((?:18|19|20|21)\d{2})\)$/);
    const title = ticketSearchTitle(suffix ? raw.slice(0, suffix.index) : raw);
    const key = titleKey(title);
    if (!key) continue;
    const value = 'year' in item ? item.year : undefined;
    const explicitYear = typeof value === 'string' || typeof value === 'number' ? Number(value) : NaN;
    const year = Number.isInteger(explicitYear) && explicitYear >= 1888 && explicitYear <= 2199
      ? explicitYear : suffix ? Number(suffix[1]) : undefined;
    if (year) titlesWithYear.add(key);
    unique.set(`${key}:${year ?? ''}`, { title, year });
  }
  return [...unique.values()]
    .filter(({ title, year }) => year !== undefined || !titlesWithYear.has(titleKey(title)))
    .slice(0, 15);
}

export function matchReelTitle({ title, year }: DetectedTitle, results: MovieSummary[]) {
  const key = titleKey(title);
  const movies = results.filter((movie) => Number.isSafeInteger(movie.id) && movie.id > 0);
  const exact = movies.filter((movie) =>
    titleKey(movie.title) === key || (movie.originalTitle && titleKey(movie.originalTitle) === key));
  const matching = year ? exact.filter((movie) => Number(movie.releaseDate?.slice(0, 4)) === year) : exact;
  // Same-name films and year conflicts need the viewer to choose. Results from
  // aliases, subtitles or imperfect audio are suggestions, never bulk-added.
  if (matching.length === 1) return { movie: matching[0], candidates: [] };
  return { candidates: (matching.length ? matching : exact.length ? exact : movies).slice(0, 4) };
}
