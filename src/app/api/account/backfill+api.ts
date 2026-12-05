import { getUserId, unauthorized } from '@/server/auth';
import { enforceRateLimit } from '@/server/rate-limit';
import { apiError } from '@/server/log';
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

  try {
    const result = await backfillWatchTime(userId);
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(request, 'account.backfill', error);
  }
}
