import { getUserId, unauthorized } from '@/server/auth';
import { parseJsonBody } from '@/server/body';
import { apiError } from '@/server/log';
import { isUuid, listBlockedUsers, setBlock } from '@/server/moderation';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();
  const limited = await enforceRateLimit(request, {
    name: 'blocks-read', limit: 120, windowSeconds: 60, userId,
  });
  if (limited) return limited;
  try {
    const users = await listBlockedUsers(userId);
    return Response.json({ users }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return apiError(request, 'blocks.list', error);
  }
}

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'blocks',
    limit: 30,
    windowSeconds: 60 * 60,
    userId,
  });
  if (limited) return limited;

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  if (!body || typeof body !== 'object') {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const target = typeof body?.userId === 'string' ? body.userId.toLowerCase() : null;
  if (!isUuid(target)) {
    return Response.json({ error: 'Invalid userId' }, { status: 400 });
  }
  if (target === userId) {
    return Response.json({ error: 'You cannot block yourself' }, { status: 400 });
  }

  if (body.blocked !== undefined && typeof body.blocked !== 'boolean') {
    return Response.json({ error: 'blocked must be a boolean' }, { status: 400 });
  }
  try {
    const result = await setBlock(userId, target, body.blocked);
    if (!result) return Response.json({ error: 'User not found' }, { status: 404 });
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(request, 'blocks.write', error);
  }
}
