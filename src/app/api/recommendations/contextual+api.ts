import { getUserId, unauthorized } from '@/server/auth';
import { apiError } from '@/server/log';
import { enforceRateLimit } from '@/server/rate-limit';
import { getContextualRecommendations } from '@/server/recommendations';
import { readRecommendationContext } from '@/server/recommendation-types';

export async function GET(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'recommendations-contextual',
    limit: 30,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;

  const url = new URL(request.url);
  const context = readRecommendationContext({
    moods: (url.searchParams.get('moods') ?? '').split(',').filter(Boolean),
    maxRuntime: url.searchParams.get('maxRuntime'),
    company: url.searchParams.get('company'),
    exploration: url.searchParams.get('exploration'),
  });

  try {
    const result = await getContextualRecommendations(userId, context, request.signal);
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(request, 'recommendations.contextual', error);
  }
}
