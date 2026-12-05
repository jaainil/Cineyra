import { getUserId, unauthorized } from '@/server/auth';
import {
  getNotifications,
  getUnreadNotificationCount,
  markNotificationsRead,
} from '@/server/community';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'notifications-read',
    limit: 120,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;

  const url = new URL(request.url);
  if (url.searchParams.get('unread') === '1') {
    const count = await getUnreadNotificationCount(userId);
    return Response.json({ count }, { headers: { 'Cache-Control': 'private, no-store' } });
  }

  const notifications = await getNotifications(userId);
  return Response.json(
    { notifications },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();
  const limited = await enforceRateLimit(request, {
    name: 'notifications-write',
    limit: 60,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;
  await markNotificationsRead(userId);
  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } });
}
