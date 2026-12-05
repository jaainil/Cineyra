import { getUserId, unauthorized } from '@/server/auth';
import { deleteReview } from '@/server/community';
import { invalidateRecommendations } from '@/server/recommendations';

export async function DELETE(_request: Request, { id }: Record<string, string>) {
  const userId = await getUserId(_request);
  if (!userId) return unauthorized();

  const reviewId = Number(id);
  if (!Number.isInteger(reviewId) || reviewId < 1) {
    return Response.json({ error: 'Invalid review id' }, { status: 400 });
  }

  const deleted = await deleteReview(userId, reviewId);
  if (!deleted) {
    return Response.json({ error: 'Review not found' }, { status: 404 });
  }
  invalidateRecommendations(userId);
  return Response.json({ ok: true });
}
