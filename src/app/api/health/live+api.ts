import { enforceRateLimit } from '@/server/rate-limit';

/**
 * Liveness probe: proves the server process and router are responding without
 * touching the database or any external dependency. Use /api/health for
 * readiness (database + required configuration).
 */
export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'health-live', limit: 120, windowSeconds: 60,
  });
  if (limited) return limited;
  return Response.json(
    { ok: true, live: true, timestamp: new Date().toISOString() },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
