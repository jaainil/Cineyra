import { cacheGet, cacheSet } from '@/lib/redis';
import type { ContextualRecommendation, RecommendationFeed } from '@/types/movie';

const RECEIPT_TTL_SECONDS = 4 * 60 * 60;
const MAX_LOCAL_RECEIPTS = 1000;
const MAX_RAILS = 7;
const MAX_TOTAL_IMPRESSIONS = 80;
const MAX_MOVIE_ID = 2_147_483_647;
const RAIL_KEY_PATTERN = /^[A-Za-z0-9:_-]{1,60}$/;
const REQUEST_ID_PATTERN = /^rec_[A-Za-z0-9_-]{6,76}$/;

export type ImpressionReceipt =
  | {
      kind: 'feed';
      userId: string;
      modelVersion: string;
      heroId: number | null;
      poolIds: number[];
      rails: Record<string, number[]>;
    }
  | {
      kind: 'contextual';
      userId: string;
      modelVersion: string;
      itemIds: number[];
    };

type StoredReceipt = ImpressionReceipt & { expiresAt: number };

export type ImpressionRailInput = { key: string; movieIds: number[] };
export type ImpressionPayload = {
  requestId: string;
  modelVersion: string;
  rails: ImpressionRailInput[];
};

export type ImpressionRow = {
  movieId: number;
  railKey: string;
  position: number;
  modelVersion: string;
};

type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

const localReceipts = new Map<string, StoredReceipt>();

function receiptKey(userId: string, requestId: string) {
  return `rec:receipt:${userId}:${requestId}`;
}

function validMovieId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_MOVIE_ID;
}

function uniqueMovieIds(values: unknown): number[] {
  const seen = new Set<number>();
  const ids: number[] = [];
  for (const value of Array.isArray(values) ? values : []) {
    const id = typeof value === 'number' ? value : NaN;
    if (!validMovieId(id) || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

function isOrderedSubsequence(ids: number[], source: number[]): boolean {
  let cursor = 0;
  for (const id of ids) {
    while (cursor < source.length && source[cursor] !== id) cursor += 1;
    if (cursor >= source.length) return false;
    cursor += 1;
  }
  return true;
}

function rememberLocal(key: string, receipt: ImpressionReceipt) {
  localReceipts.delete(key);
  localReceipts.set(key, { ...receipt, expiresAt: Date.now() + RECEIPT_TTL_SECONDS * 1000 });
  while (localReceipts.size > MAX_LOCAL_RECEIPTS) {
    const oldest = localReceipts.keys().next().value;
    if (oldest === undefined) break;
    localReceipts.delete(oldest);
  }
}

async function storeReceipt(key: string, receipt: ImpressionReceipt) {
  rememberLocal(key, receipt);
  await cacheSet(key, receipt, RECEIPT_TTL_SECONDS);
}

export async function recordFeedImpressionReceipt(userId: string, feed: RecommendationFeed) {
  if (!feed.personalized) return;
  const rails: Record<string, number[]> = {};
  for (const rail of feed.rails) {
    const ids = uniqueMovieIds(rail.movies.map((movie) => movie.id));
    if (ids.length) rails[rail.key] = ids;
  }
  const heroId = feed.hero && validMovieId(feed.hero.id) ? feed.hero.id : null;
  const poolIds = uniqueMovieIds([
    ...(heroId === null ? [] : [heroId]),
    ...Object.values(rails).flat(),
    ...(feed.reserve ?? []).map((movie) => movie.id),
  ]);
  if (heroId === null && poolIds.length === 0) return;
  await storeReceipt(receiptKey(userId, feed.requestId), {
    kind: 'feed',
    userId,
    modelVersion: feed.modelVersion,
    heroId,
    poolIds,
    rails,
  });
}

export async function recordContextualImpressionReceipt(
  userId: string,
  result: ContextualRecommendation
) {
  const itemIds = uniqueMovieIds(result.items.map((movie) => movie.id));
  if (!itemIds.length) return;
  await storeReceipt(receiptKey(userId, result.requestId), {
    kind: 'contextual',
    userId,
    modelVersion: result.modelVersion,
    itemIds,
  });
}

export async function readImpressionReceipt(
  userId: string,
  requestId: string
): Promise<ImpressionReceipt | null> {
  const key = receiptKey(userId, requestId);
  const local = localReceipts.get(key);
  if (local) {
    if (local.expiresAt > Date.now()) return local;
    localReceipts.delete(key);
  }
  const shared = await cacheGet<ImpressionReceipt>(key);
  if (!shared || typeof shared !== 'object') return null;
  if (shared.kind === 'feed') {
    if (
      shared.userId !== userId ||
      typeof shared.modelVersion !== 'string' ||
      !Array.isArray(shared.poolIds) ||
      !shared.rails ||
      typeof shared.rails !== 'object'
    ) return null;
  } else if (shared.kind === 'contextual') {
    if (
      shared.userId !== userId ||
      typeof shared.modelVersion !== 'string' ||
      !Array.isArray(shared.itemIds)
    ) return null;
  } else {
    return null;
  }
  rememberLocal(key, shared);
  return shared;
}

export function parseImpressionPayload(raw: unknown): ParseResult<ImpressionPayload> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid impressions payload.' };
  }
  const body = raw as Record<string, unknown>;
  const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
  if (!REQUEST_ID_PATTERN.test(requestId)) {
    return { ok: false, error: 'Invalid recommendation request id.' };
  }
  const modelVersion = typeof body.modelVersion === 'string' ? body.modelVersion.trim() : '';
  if (!modelVersion || modelVersion.length > 40) {
    return { ok: false, error: 'Invalid model version.' };
  }
  if (!Array.isArray(body.rails) || body.rails.length === 0 || body.rails.length > MAX_RAILS) {
    return { ok: false, error: 'Invalid impression rails.' };
  }

  const rails: ImpressionRailInput[] = [];
  const seenRailKeys = new Set<string>();
  const seenMovieIds = new Set<number>();
  let total = 0;

  for (const rawRail of body.rails) {
    if (!rawRail || typeof rawRail !== 'object' || Array.isArray(rawRail)) {
      return { ok: false, error: 'Malformed impression rail.' };
    }
    const rail = rawRail as Record<string, unknown>;
    const key = typeof rail.key === 'string' ? rail.key : '';
    if (!RAIL_KEY_PATTERN.test(key) || seenRailKeys.has(key)) {
      return { ok: false, error: 'Invalid or duplicate impression rail key.' };
    }
    seenRailKeys.add(key);
    if (!Array.isArray(rail.movieIds) || rail.movieIds.length === 0 || rail.movieIds.length > MAX_TOTAL_IMPRESSIONS) {
      return { ok: false, error: 'Invalid impression movie list.' };
    }
    total += rail.movieIds.length;
    if (total > MAX_TOTAL_IMPRESSIONS) {
      return { ok: false, error: 'Too many impressions in one request.' };
    }
    const movieIds: number[] = [];
    for (const id of rail.movieIds) {
      if (!validMovieId(id)) return { ok: false, error: 'Invalid movie id in impressions.' };
      if (seenMovieIds.has(id)) return { ok: false, error: 'Duplicate movie in impressions.' };
      seenMovieIds.add(id);
      movieIds.push(id);
    }
    rails.push({ key, movieIds });
  }

  return { ok: true, value: { requestId, modelVersion, rails } };
}

export function validateImpressionsAgainstReceipt(
  receipt: ImpressionReceipt,
  payload: ImpressionPayload
): ParseResult<ImpressionRow[]> {
  if (receipt.modelVersion !== payload.modelVersion) {
    return { ok: false, error: 'Unknown recommendation model version.' };
  }

  if (receipt.kind === 'feed') {
    const pool = new Set(receipt.poolIds);
    for (const rail of payload.rails) {
      const separator = rail.key.indexOf(':');
      if (separator <= 0 || separator === rail.key.length - 1) {
        return { ok: false, error: 'Invalid impression rail surface.' };
      }
      const surface = rail.key.slice(0, separator);
      const name = rail.key.slice(separator + 1);
      if (surface !== 'home' && surface !== 'discover') {
        return { ok: false, error: 'Impressions do not match a known surface.' };
      }
      if (name === 'hero') {
        if (rail.movieIds.length !== 1) {
          return { ok: false, error: 'Hero impressions must contain exactly one title.' };
        }
        if (surface === 'home' && (receipt.heroId === null || rail.movieIds[0] !== receipt.heroId)) {
          return { ok: false, error: 'Hero impression does not match the recommendation feed.' };
        }
      } else if (surface === 'discover') {
        // Discover only renders the synthetic filtered "for-you" shelf.
        if (name !== 'for-you') {
          return { ok: false, error: 'Impressions reference an unknown rail.' };
        }
      } else if (!Object.prototype.hasOwnProperty.call(receipt.rails, name)) {
        return { ok: false, error: 'Impressions reference an unknown rail.' };
      }
      if (rail.movieIds.some((id) => !pool.has(id))) {
        return { ok: false, error: 'Impressions reference a title outside the recommendation feed.' };
      }
      // Home logs each feed rail in order, so its titles must be an ordered
      // subset of that rail. Discover builds a genre-filtered "for-you" shelf
      // from the whole feed in order, so it must preserve pool order.
      const expectedRail = receipt.rails[name];
      if (surface === 'home' && name !== 'hero' && expectedRail) {
        if (!isOrderedSubsequence(rail.movieIds, expectedRail)) {
          return { ok: false, error: 'Impression titles do not match that rail.' };
        }
      }
      if (surface === 'discover' && name === 'for-you' && !isOrderedSubsequence(rail.movieIds, receipt.poolIds)) {
        return { ok: false, error: 'Impression order does not match the recommendation feed.' };
      }
    }
  } else {
    if (payload.rails.length !== 1 || payload.rails[0].key !== 'for-you:contextual') {
      return { ok: false, error: 'Contextual impressions must use the for-you contextual rail.' };
    }
    const movieIds = payload.rails[0].movieIds;
    if (movieIds.length > receipt.itemIds.length) {
      return { ok: false, error: 'Impressions exceed the contextual recommendation feed.' };
    }
    for (let index = 0; index < movieIds.length; index += 1) {
      if (movieIds[index] !== receipt.itemIds[index]) {
        return { ok: false, error: 'Impression order does not match the contextual recommendation feed.' };
      }
    }
  }

  const rows: ImpressionRow[] = [];
  for (const rail of payload.rails) {
    rail.movieIds.forEach((movieId, position) => {
      rows.push({ movieId, railKey: rail.key, position, modelVersion: payload.modelVersion });
    });
  }
  return { ok: true, value: rows };
}

export function resetImpressionReceiptsForTests() {
  localReceipts.clear();
}
