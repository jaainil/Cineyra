import Fuse from 'fuse.js';

import { offlineMovies, offlineSearch } from '@/lib/offline';
import { getSearchCorpus, searchMulti } from '@/server/tmdb';
import type { CatalogSearch, SearchItem } from '@/types/movie';

const cache = new Map<string, { at: number; data: CatalogSearch }>();
const TTL = 5 * 60 * 1000;
export const MAX_SEARCH_PAGE = 500;
const FUSE_OPTIONS = {
  keys: ['title'],
  includeScore: true,
  threshold: 0.6,
  ignoreLocation: true,
  ignoreDiacritics: true,
  minMatchCharLength: 2,
};

function toItem(movie: (typeof offlineMovies)[number]): SearchItem {
  return { ...movie, mediaType: 'movie' };
}

function dedupe(items: SearchItem[]) {
  const byId = new Map<string, SearchItem>();
  for (const item of items) byId.set(`${item.mediaType}:${item.id}`, item);
  return [...byId.values()];
}

function empty(): CatalogSearch {
  return { page: 1, totalPages: 1, totalResults: 0, results: [], source: 'offline', fuzzy: false };
}

/** Fuse returns 0 for a perfect match and 1 for a mismatch. */
function searchWithFuse<T extends { title: string }>(query: string, items: T[], limit = 80) {
  if (!items.length) return [];
  return new Fuse(items, FUSE_OPTIONS).search(query, { limit });
}

/** Relevance first, with popularity breaking near-ties toward the title people mean. */
function editSimilarity(a: string, b: string) {
  if (a === b) return 1;
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0];
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const saved = previous[j];
      previous[j] = Math.min(
        previous[j] + 1,
        previous[j - 1] + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      diagonal = saved;
    }
  }
  return 1 - previous[b.length] / Math.max(a.length, b.length);
}

function tokenScore(query: string, title: string) {
  if (title === query) return 1;
  if (title.startsWith(query) || query.startsWith(title)) return 0.85;
  return editSimilarity(query, title);
}

const GENERIC_QUERY_WORDS = new Set(['the', 'a', 'an', 'of', 'and', 'part', 'to', 'in', 'for']);

/** Typo recovery: every query word needs some match, then popularity breaks ties. */
function rankFuzzy<T extends SearchItem & { title: string }>(query: string, items: T[], limit: number) {
  const queryTokens = query.toLowerCase().split(/\s+/).filter((token) => token.length > 1);
  const coreTokens = queryTokens.filter(
    (token) => token.length > 3 && !GENERIC_QUERY_WORDS.has(token)
  );
  const fuseScores = new Map<T, number>();
  for (const { item, score } of searchWithFuse(query, items, items.length)) {
    fuseScores.set(item, score ?? 1);
  }
  return items
    .flatMap((item) => {
      const fuseScore = fuseScores.get(item);
      if (fuseScore === undefined) return [];
      const titleTokens = item.title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      const coverage = queryTokens.length
        ? queryTokens.reduce(
            (sum, token) =>
              sum + Math.max(0, ...titleTokens.map((candidate) => tokenScore(token, candidate))),
            0
          ) / queryTokens.length
        : 0;
      if (coverage < 0.4) return [];
      // A distinctive word (not "the", "part", a number) must match, so
      // "PUSHPA THE RULE Part 2" cannot surface an unrelated "Part II".
      const coreCoverage = coreTokens.length
        ? coreTokens.reduce(
            (sum, token) =>
              sum + Math.max(0, ...titleTokens.map((candidate) => tokenScore(token, candidate))),
            0
          ) / coreTokens.length
        : coverage;
      if (coreCoverage < 0.5) return [];
      const popularity = Math.min(1, Math.log10(1 + Math.max(0, item.popularity)) / 4);
      return [{
        item,
        rank: coreCoverage * 0.35 + coverage * 0.25 + (1 - fuseScore) * 0.2 + popularity * 0.2,
      }];
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit)
    .map(({ item }) => item);
}

function rankByRelevance<T extends SearchItem & { title: string }>(
  query: string,
  items: T[],
  limit = 40,
  popularityWeight = 0.18
) {
  const popularity = (item: T) =>
    Math.min(1, Math.log10(1 + Math.max(0, item.popularity)) / 4);
  return searchWithFuse(query, items, Math.max(limit, items.length))
    .map(({ item, score }) => ({
      item,
      rank: (1 - (score ?? 1)) * (1 - popularityWeight) + popularity(item) * popularityWeight,
    }))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit)
    .map(({ item }) => item);
}

export async function searchCatalog(rawQuery: string, page = 1): Promise<CatalogSearch> {
  const query = rawQuery.trim().slice(0, 120);
  if (!query) return empty();
  const key = `${query.toLowerCase()}|${page}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < TTL) return cached.data;

  let results: SearchItem[] = [];
  let source: CatalogSearch['source'] = 'tmdb';
  let fuzzy = false;
  // Real TMDB pagination totals. Previously discarded and replaced with a
  // hardcoded totalPages=5 and the length of the ranked slice, so clients
  // stopped at page 5 and showed counts that didn't match reality.
  let exactTotals: { totalPages: number; totalResults: number } | null = null;

  try {
    const exact = await searchMulti(query, page);
    exactTotals = { totalPages: exact.totalPages, totalResults: exact.totalResults };
    results = rankByRelevance(query, exact.results);
    const bestExact = searchWithFuse(query, results, 1)[0]?.score ?? 1;

    // Recover typos from a bounded corpus when TMDB found nothing close.
    if (page === 1 && (!results.length || bestExact > 0.25)) {
      // A query token usually survives a typo in another word: "stranger thngs".
      const tokens = query.split(/\s+/).filter((token) => token.length >= 3).slice(0, 4);
      const tokenResults = await Promise.allSettled(tokens.map((token) => searchMulti(token, 1)));
      const expanded = tokenResults.flatMap((result) =>
        result.status === 'fulfilled' ? result.value.results : []
      );
      const corpus = dedupe([
        ...expanded,
        ...(await getSearchCorpus()),
        ...offlineMovies.map(toItem),
      ]);
      const matches = rankFuzzy(query, corpus, 40);
      if (matches.length) {
        fuzzy = true;
        results = matches;
      }
    }

    if (!results.length && page === 1) throw new Error('No TMDB results');
  } catch (error) {
    // A later-page outage must not replay page-one offline results. Let the
    // client retry that page without advancing or polluting the cache.
    if (page > 1) throw error;
    source = 'offline';
    results = offlineSearch(query).map(toItem);
    if (!results.length && page === 1) {
      const matches = rankFuzzy(query, offlineMovies.map(toItem), 18);
      if (matches.length) {
        fuzzy = true;
        results = matches;
      }
    }
  }

  const useExactTotals = !fuzzy && source === 'tmdb' && exactTotals !== null;
  const data: CatalogSearch = {
    page,
    totalPages: useExactTotals && exactTotals
      ? Math.max(1, Math.min(MAX_SEARCH_PAGE, exactTotals.totalPages))
      : 1,
    totalResults: useExactTotals && exactTotals ? exactTotals.totalResults : results.length,
    results: results.slice(0, 40),
    source,
    fuzzy,
  };
  cache.delete(key);
  cache.set(key, { at: Date.now(), data });
  if (cache.size > 300) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  return data;
}
