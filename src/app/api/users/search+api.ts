import { getUserId } from '@/server/auth';
import { searchProfiles } from '@/server/community';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'user-search',
    limit: 30,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const userId = await getUserId(request);
  const query = (new URL(request.url).searchParams.get('query') ?? '').trim();
  if (query.length < 2) {
    return Response.json({ users: [] }, { headers: { 'Cache-Control': 'private, no-store' } });
  }
  const users = await searchProfiles(query, userId, 8);
  return Response.json({ users }, { headers: { 'Cache-Control': 'private, no-store' } });
}
