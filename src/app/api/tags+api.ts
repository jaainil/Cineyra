import { getUserId, unauthorized } from '@/server/auth';
import { parseJsonBody } from '@/server/body';
import { apiError } from '@/server/log';
import { respondToTag } from '@/server/community';
import { enforceRateLimit } from '@/server/rate-limit';
import { invalidateRecommendations } from '@/server/recommendations';

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'tags',
    limit: 60,
    windowSeconds: 60 * 60,
    userId,
  });
  if (limited) return limited;

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const reviewId = Number((body as Record<string, unknown> | null)?.reviewId);
  const action = (body as Record<string, unknown> | null)?.action;
  if (!Number.isSafeInteger(reviewId) || reviewId < 1 ||
      (action !== 'accept' && action !== 'decline')) {
    return Response.json({ error: 'Invalid tag action' }, { status: 400 });
  }

  try {
    const result = await respondToTag(userId, reviewId, action);
    if (!result) {
      return Response.json({ error: 'Tag request not found' }, { status: 404 });
    }
    if (result.accepted) await invalidateRecommendations(userId);
    return Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return apiError(request, 'tags.respond', error);
  }
}
