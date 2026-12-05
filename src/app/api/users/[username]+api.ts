import { getUserId } from '@/server/auth';
import { getProfileByUsername } from '@/server/community';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request, { username }: Record<string, string>) {
  const limited = await enforceRateLimit(request, {
    name: 'user-profile',
    limit: 60,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const viewerId = await getUserId(request);
  const handle = String(username ?? '').slice(0, 60);
  const profile = await getProfileByUsername(handle, viewerId);
  if (!profile) {
    return Response.json({ error: 'Profile not found' }, { status: 404 });
  }
  return Response.json(
    { profile },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}
