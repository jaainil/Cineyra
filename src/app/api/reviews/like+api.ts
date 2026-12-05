import { getUserId, unauthorized } from '@/server/auth';
import { toggleReviewLike } from '@/server/community';
import { invalidateRecommendations } from '@/server/recommendations';
import { enforceRateLimit } from '@/server/rate-limit';

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'review-like',
    limit: 120,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;

  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const reviewId = Number(body?.reviewId);
  if (!Number.isInteger(reviewId) || reviewId < 1) {
    return Response.json({ error: 'reviewId is required' }, { status: 400 });
  }

  const result = await toggleReviewLike(userId, reviewId);
  invalidateRecommendations(userId);
  return Response.json(result);
}
