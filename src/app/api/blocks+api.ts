import { getUserId, unauthorized } from '@/server/auth';
import { isUuid, listBlockedUsers, toggleBlock } from '@/server/moderation';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();
  const users = await listBlockedUsers(userId);
  return Response.json({ users }, { headers: { 'Cache-Control': 'private, no-store' } });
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

  const body = await request.json().catch(() => null);
  const target = (body as Record<string, unknown> | null)?.userId;
  if (!isUuid(target)) {
    return Response.json({ error: 'Invalid userId' }, { status: 400 });
  }
  if (target === userId) {
    return Response.json({ error: 'You cannot block yourself' }, { status: 400 });
  }

  const result = await toggleBlock(userId, target);
  return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
