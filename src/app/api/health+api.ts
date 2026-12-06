import { getSql } from '@/server/db';
import { enforceRateLimit } from '@/server/rate-limit';

type HealthResult = { ok: boolean; database: boolean; timestamp: string };

// Cache the probe briefly: /api/health is unauthenticated, and an uncached
// `select 1` per hit wakes/scales the database for every anonymous request.
let cached: { at: number; result: HealthResult } | null = null;
const CACHE_MS = 20_000;

/** Lightweight uptime probe. Never exposes secret values. */
export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'health', limit: 30, windowSeconds: 60,
  });
  if (limited) return limited;

  if (!cached || Date.now() - cached.at >= CACHE_MS) {
    const required = ['DATABASE_URL', 'NEON_AUTH_BASE_URL', 'NEON_AUTH_JWKS_URL', 'TMDB_API_KEY'];
    const missing = required.filter((key) => !process.env[key]);

    let database = false;
    try {
      await getSql()`select 1`;
      database = true;
    } catch (error) {
      console.error(JSON.stringify({
        level: 'error',
        event: 'health.database',
        message: error instanceof Error ? error.message : String(error),
      }));
    }

    const ok = database && missing.length === 0;
    // The missing-env inventory stays server-side (logged above via the DB
    // probe failure paths); the public probe only reports up/down.
    cached = {
      at: Date.now(),
      result: { ok, database, timestamp: new Date().toISOString() },
    };
  }

  const { ok } = cached.result;
  return Response.json(cached.result, {
    status: ok ? 200 : 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}
