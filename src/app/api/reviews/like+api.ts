import { getUserId, unauthorized } from '@/server/auth';
import { setReviewLike } from '@/server/community';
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
  if (!Number.isSafeInteger(reviewId) || reviewId < 1) {
    return Response.json({ error: 'reviewId is required' }, { status: 400 });
  }

  if (body.liked !== undefined && typeof body.liked !== 'boolean') {
    return Response.json({ error: 'liked must be a boolean' }, { status: 400 });
  }
  const result = await setReviewLike(userId, reviewId, body.liked);
  if (!result) return Response.json({ error: 'Review not found' }, { status: 404 });
  invalidateRecommendations(userId);
  return Response.json(result);
}
