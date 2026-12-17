import { getUserId, unauthorized } from '@/server/auth';
import { getPersonalizedRecommendations } from '@/server/recommendations';
import { enforceRateLimit } from '@/server/rate-limit';
import { apiError } from '@/server/log';

export async function GET(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'recommendations',
    limit: 30,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;

  try {
    const feed = await getPersonalizedRecommendations(userId, request.signal);
    return Response.json(feed, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(request, 'recommendations.get', error);
  }
}
