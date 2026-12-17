import { getUserId, unauthorized } from '@/server/auth';
import { apiError } from '@/server/log';
import { deleteReview, getReviewById } from '@/server/community';
import { invalidateRecommendations } from '@/server/recommendations';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request, { id }: Record<string, string>) {
  const headers = { 'Cache-Control': 'private, no-store' };
  try {
    const viewerId = await getUserId(request);
    const limited = await enforceRateLimit(request, {
      name: 'review-detail', limit: 120, windowSeconds: 60, userId: viewerId,
    });
    if (limited) return limited;
    if (!/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647) {
      return Response.json({ error: 'Invalid review id' }, { status: 400, headers });
    }
    const review = await getReviewById(Number(id), viewerId);
    if (!review) return Response.json({ error: 'Review not found' }, { status: 404, headers });
    return Response.json({ review }, { headers });
  } catch (error) {
    return apiError(request, 'reviews.detail', error);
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
  invalidateRecommendations(userId);
  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } });
}
