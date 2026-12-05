import { getUserId, unauthorized } from '@/server/auth';
import { enforceRateLimit } from '@/server/rate-limit';
import { backfillWatchTime } from '@/server/watch-time';

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'runtime-backfill',
    limit: 3,
    windowSeconds: 24 * 60 * 60,
    userId,
  });
  if (limited) return limited;

  const result = await backfillWatchTime(userId);
  return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
