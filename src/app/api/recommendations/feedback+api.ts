import { getUserId, unauthorized } from '@/server/auth';
import { parseJsonBody } from '@/server/body';
import { getSql } from '@/server/db';
import { apiError } from '@/server/log';
import { enforceRateLimit } from '@/server/rate-limit';
import { invalidateRecommendations } from '@/server/recommendations';
import { readFeedbackAction } from '@/lib/recommendation-feedback';

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'recommendations-feedback',
    limit: 60,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;

  const parsedBody = await parseJsonBody<Record<string, unknown>>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const movieId = Number(body?.movieId);
  const action = readFeedbackAction(body?.action);
  if (!Number.isInteger(movieId) || movieId < 1 || movieId > 2147483647 || !action) {
    return Response.json({ error: 'Invalid feedback' }, { status: 400 });
  }

  const surface = typeof body?.surface === 'string' ? body.surface.slice(0, 40) : 'home';
  const context = body?.context && typeof body.context === 'object' && !Array.isArray(body.context)
    ? body.context
    : {};
  // Context is arbitrary client JSON stored verbatim; cap its stored size.
  if (JSON.stringify(context).length > 8 * 1024) {
    return Response.json({ error: 'Feedback context is too large' }, { status: 400 });
  }

  try {
    const sql = getSql();
    await sql`
      insert into public.recommendation_feedback (user_id, movie_id, action, surface, context)
      values (${userId}::uuid, ${movieId}, ${action}, ${surface}, ${JSON.stringify(context)}::jsonb)
      on conflict (user_id, movie_id, action) do update set
        surface = excluded.surface,
        context = excluded.context,
        created_at = now()
    `;
    await invalidateRecommendations(userId);
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(request, 'recommendations.feedback', error);
  }
}
