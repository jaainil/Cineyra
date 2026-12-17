import { getUserId, unauthorized } from '@/server/auth';
import { apiError } from '@/server/log';
import { sharedTarget } from '@/lib/shared-links';
import { deleteReview, getReviewById } from '@/server/community';
import { invalidateRecommendations } from '@/server/recommendations';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request, { id }: Record<string, string>) {
  try {
    const viewer = await getUserId(request);
    const limited = await enforceRateLimit(request, { name: 'review-link-read', limit: 120, windowSeconds: 60, userId: viewer });
    if (limited) return limited;
    if (!sharedTarget('review', id)) {
      return Response.json({ error: 'Invalid review id' }, { status: 400 });
    }
    const review = await getReviewById(Number(id), viewer);
    const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
    return review
      ? Response.json({ review }, { headers })
      : Response.json({ error: 'Review not found or unavailable' }, { status: 404, headers });
  } catch (error) {
    return apiError(request, 'reviews.read-one', error);
  }
}

export async function DELETE(_request: Request, { id }: Record<string, string>) {
  const userId = await getUserId(_request);
  if (!userId) return unauthorized();
  const limited = await enforceRateLimit(_request, {
    name: 'review-delete', limit: 30, windowSeconds: 60, userId,
  });
  if (limited) return limited;

  const reviewId = Number(id);
  if (!Number.isInteger(reviewId) || reviewId < 1) {
    return Response.json({ error: 'Invalid review id' }, { status: 400 });
  }

  try {
    const deleted = await deleteReview(userId, reviewId);
    if (!deleted) {
      return Response.json({ error: 'Review not found' }, { status: 404 });
    }
  } catch (error) {
    return apiError(_request, 'reviews.delete', error);
  }
  await invalidateRecommendations(userId);
  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } });
}
