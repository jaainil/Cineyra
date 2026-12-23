import { getUserId, unauthorized } from '@/server/auth';
import { apiError } from '@/server/log';
import { deleteReview } from '@/server/community';
import { invalidateRecommendations } from '@/server/recommendations';
import { enforceRateLimit } from '@/server/rate-limit';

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
    const result = await deleteReview(userId, reviewId);
    if (result === 'missing') {
      return Response.json({ error: 'Review not found' }, { status: 404 });
    }
    if (result === 'moderated') {
      return Response.json(
        {
          error: 'This review was hidden by moderation and can’t be deleted. Contact support if you need help.',
          code: 'review_moderated',
        },
        { status: 409, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  } catch (error) {
    return apiError(_request, 'reviews.delete', error);
  }
  await invalidateRecommendations(userId);
  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } });
}
