import { getSql } from '@/server/db';

/** Lightweight uptime probe. Never exposes secret values. */
export async function GET() {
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
  return Response.json(
    {
      ok,
      database,
      missing,
      timestamp: new Date().toISOString(),
    },
    {
      status: ok ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}
