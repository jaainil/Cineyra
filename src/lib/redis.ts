import { Redis } from '@upstash/redis';

/**
 * Server-only Upstash Redis client.
 *
 * Missing credentials (local development, unit tests) disable Redis cleanly so
 * every caller can fall back to its existing database / in-memory path.
 * Tests never touch a real database unless explicitly opted in.
 */
const KEY_PREFIX = 'cineyra:';

let client: Redis | null | undefined;

export function redisKey(name: string) {
  return `${KEY_PREFIX}${name}`;
}

export function redisEnabled() {
  if (process.env.NODE_ENV === 'test' && process.env.UPSTASH_REDIS_TEST !== 'true') {
    return false;
  }
  return Boolean(
    process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
  );
}

export function getRedis(): Redis | null {
  if (client !== undefined) return client;
  if (!redisEnabled()) {
    client = null;
    return client;
  }
  client = new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL!,
    token: process.env.UPSTASH_REDIS_REST_TOKEN!,
    enableAutoPipelining: true,
    retry: { retries: 2 },
    cache: 'no-store',
  });
  return client;
}

/** Test helper: drop the cached client after changing environment variables. */
export function resetRedisClientForTests() {
  client = undefined;
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    return await redis.get<T>(redisKey(key));
  } catch {
    return null;
  }
}

export async function cacheSet(key: string, value: unknown, ttlSeconds: number) {
  const redis = getRedis();
  if (!redis || ttlSeconds <= 0) return;
  try {
    await redis.set(redisKey(key), value, { ex: Math.ceil(ttlSeconds) });
  } catch {
    // Cache writes are best effort; callers always have a source of truth.
  }
}

export async function cacheDelete(...keys: string[]) {
  const redis = getRedis();
  if (!redis || !keys.length) return;
  try {
    await redis.del(...keys.map(redisKey));
  } catch {
    // Best effort invalidation.
  }
}

export async function cacheIncrement(key: string, ttlSeconds?: number) {
  const redis = getRedis();
  if (!redis) return null;
  try {
    const count = await redis.incr(redisKey(key));
    if (ttlSeconds && count === 1) {
      await redis.expire(redisKey(key), Math.ceil(ttlSeconds));
    }
    return count;
  } catch {
    return null;
  }
}

const inflight = new Map<string, Promise<unknown>>();

async function runLoader<T>(
  cacheKey: string,
  loader: () => Promise<T>,
  ttlSeconds: number,
  staleSeconds: number,
  freshOnly = false
): Promise<T> {
  const existing = inflight.get(cacheKey);
  if (existing) return existing as Promise<T>;
  const task = (async () => {
    const value = await loader();
    if (!freshOnly) {
      const redis = getRedis();
      if (redis) {
        try {
          await redis.set(
            redisKey(cacheKey),
            { v: value, exp: Date.now() + ttlSeconds * 1000 },
            { ex: Math.ceil(ttlSeconds + staleSeconds) }
          );
        } catch {
          // Ignore cache write failures.
        }
      }
    }
    return value;
  })();
  inflight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    if (inflight.get(cacheKey) === task) inflight.delete(cacheKey);
  }
}

/**
 * Cache-aside JSON read with optional stale-while-revalidate. Values are
 * stored as `{ v, exp }` with the Redis TTL covering both the fresh and stale
 * windows. A stale hit returns immediately and refreshes in the background.
 */
export async function cachedJson<T>(
  key: string,
  options: { ttlSeconds: number; staleSeconds?: number },
  loader: () => Promise<T>
): Promise<T> {
  const staleSeconds = options.staleSeconds ?? 0;
  const cacheKey = key;
  const redis = getRedis();
  if (!redis) return runLoader(cacheKey, loader, options.ttlSeconds, staleSeconds, true);

  try {
    const entry = await redis.get<{ v: T; exp: number }>(redisKey(key));
    if (
      entry &&
      typeof entry === 'object' &&
      'v' in entry &&
      typeof entry.exp === 'number'
    ) {
      if (Date.now() < entry.exp) return entry.v;
      if (staleSeconds > 0 && Date.now() < entry.exp + staleSeconds * 1000) {
        // Background revalidation; failure is ignored so stale data keeps serving.
        void runLoader(
          cacheKey,
          loader,
          options.ttlSeconds,
          staleSeconds
        ).catch(() => undefined);
        return entry.v;
      }
    }
  } catch {
    // Fall through to the loader on Redis read failures.
  }

  return runLoader(cacheKey, loader, options.ttlSeconds, staleSeconds);
}

/** Remaining milliseconds before an AbortSignal, or undefined when unbounded. */
export function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason ?? new Error('Aborted'));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new Error('Aborted'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      }
    );
  });
}
