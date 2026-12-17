import { cacheGet, cacheSet } from '@/lib/redis';
import { getSql } from '@/server/db';
import { logWarn } from '@/server/log';
import { enforceRateLimit } from '@/server/rate-limit';

type HealthResult = { ok: boolean; database: boolean; timestamp: string };

const HEALTH_CACHE_KEY = 'health:status:v1';
const CACHE_SECONDS = 30;

// Per-instance fallback when Redis is not configured; also avoids re-probing
// when several requests arrive while a shared cache miss is resolving.
let local: { at: number; result: HealthResult } | null = null;
let inflight: Promise<HealthResult> | null = null;

async function probe(): Promise<HealthResult> {
  const required = ['DATABASE_URL', 'NEON_AUTH_BASE_URL', 'NEON_AUTH_JWKS_URL', 'TMDB_API_KEY'];
  const missing = required.filter((key) => !process.env[key]);

  let database = false;
  try {
    await getSql()`select 1`;
    database = true;
  } catch (error) {
    logWarn('health.database', {
      message: error instanceof Error ? error.message : String(error),
    });
  }

  return {
    ok: database && missing.length === 0,
    database,
    timestamp: new Date().toISOString(),
  };
}

async function readHealth(): Promise<HealthResult> {
  if (local && Date.now() - local.at < CACHE_SECONDS * 1000) return local.result;
  const shared = await cacheGet<HealthResult>(HEALTH_CACHE_KEY);
  if (shared && typeof shared.ok === 'boolean') {
    local = { at: Date.now(), result: shared };
    return shared;
  }
  if (!inflight) {
    inflight = probe()
      .then(async (result) => {
        local = { at: Date.now(), result };
        await cacheSet(HEALTH_CACHE_KEY, result, CACHE_SECONDS);
        return result;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** Readiness/uptime probe. Returns 503 when the database or required env is missing. */
export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'health', limit: 30, windowSeconds: 60,
  });
  if (limited) return limited;

  const result = await readHealth();
  return Response.json(result, {
    status: result.ok ? 200 : 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}
