import { getUserId, unauthorized } from '@/server/auth';
import { parseJsonBody } from '@/server/body';
import { getSql } from '@/server/db';
import { apiError } from '@/server/log';
import { enforceRateLimit } from '@/server/rate-limit';
import {
  parseImpressionPayload,
  readImpressionReceipt,
  validateImpressionsAgainstReceipt,
} from '@/server/recommendation-impressions';

function invalidImpressions(error: string) {
  return Response.json(
    { error, code: 'invalid_impressions' },
    { status: 400, headers: { 'Cache-Control': 'no-store' } }
  );
}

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
  const parsed = parseImpressionPayload(parsedBody.body);
  if (!parsed.ok) return invalidImpressions(parsed.error);

  try {
    const receipt = await readImpressionReceipt(userId, parsed.value.requestId);
    if (!receipt) {
      return invalidImpressions('Unknown or expired recommendation request.');
    }
    const validated = validateImpressionsAgainstReceipt(receipt, parsed.value);
    if (!validated.ok) return invalidImpressions(validated.error);

    const sql = getSql();
    await sql`
      insert into public.recommendation_impressions
        (user_id, request_id, movie_id, rail_key, position, model_version)
      select ${userId}::uuid, ${parsed.value.requestId}, movie_id, rail_key, position, model_version
      from unnest(
        ${validated.value.map((row) => row.movieId)}::int[],
        ${validated.value.map((row) => row.railKey)}::text[],
        ${validated.value.map((row) => row.position)}::int[],
        ${validated.value.map((row) => row.modelVersion)}::text[]
      ) as rows(movie_id, rail_key, position, model_version)
      on conflict do nothing
    `;
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(request, 'recommendations.impressions', error);
  }
}
