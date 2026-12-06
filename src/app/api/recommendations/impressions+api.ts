import { getUserId, unauthorized } from '@/server/auth';
import { parseJsonBody } from '@/server/body';
import { getSql } from '@/server/db';
import { apiError } from '@/server/log';
import { enforceRateLimit } from '@/server/rate-limit';

type RailPayload = { key: string; movieIds: number[] };

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'recommendations-impressions',
    limit: 60,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;

  const parsedBody = await parseJsonBody<Record<string, unknown>>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const requestId = typeof body?.requestId === 'string' ? body.requestId.slice(0, 80) : '';
  const modelVersion = typeof body?.modelVersion === 'string'
    ? body.modelVersion.slice(0, 40)
    : null;
  if (!requestId || !Array.isArray(body?.rails)) {
    return Response.json({ error: 'Invalid impressions' }, { status: 400 });
  }

  const movieIds: number[] = [];
  const railKeys: string[] = [];
  const positions: number[] = [];
  for (const rail of (body.rails as RailPayload[]).slice(0, 7)) {
    if (!rail || typeof rail.key !== 'string' || !Array.isArray(rail.movieIds)) continue;
    const key = rail.key.slice(0, 60);
    rail.movieIds.slice(0, 80 - movieIds.length).forEach((id, index) => {
      const movieId = Number(id);
      if (!Number.isInteger(movieId) || movieId < 1 || movieId > 2147483647) return;
      movieIds.push(movieId);
      railKeys.push(key);
      positions.push(index);
    });
  }
  if (!movieIds.length) return Response.json({ ok: true });

  try {
    const sql = getSql();
    await sql`
      insert into public.recommendation_impressions
        (user_id, request_id, movie_id, rail_key, position, model_version)
      select ${userId}::uuid, ${requestId}, movie_id, rail_key, position, ${modelVersion}
      from unnest(${movieIds}::int[], ${railKeys}::text[], ${positions}::int[])
        as rows(movie_id, rail_key, position)
      on conflict do nothing
    `;
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(request, 'recommendations.impressions', error);
  }
}
