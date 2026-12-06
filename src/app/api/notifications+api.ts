import { getUserId, unauthorized } from '@/server/auth';
import {
  clearNotifications,
  getNotifications,
  getUnreadNotificationCount,
  markNotificationsRead,
} from '@/server/community';
import { enforceRateLimit } from '@/server/rate-limit';
import { materializeReleaseReminders } from '@/server/release-reminders';
import { apiError } from '@/server/log';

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

  try {
    const url = new URL(request.url);
    if (url.searchParams.get('unread') === '1') {
      const count = await getUnreadNotificationCount(userId);
      return Response.json({ count }, { headers: { 'Cache-Control': 'private, no-store' } });
    }

    await materializeReleaseReminders(userId).catch((error) => {
      console.error('[notifications] release reminder materialization failed', error);
    });
    const notifications = await getNotifications(userId);
    return Response.json(
      { notifications },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error) {
    return apiError(request, 'notifications.read', error);
  }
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
  try {
    await markNotificationsRead(userId);
  } catch (error) {
    return apiError(request, 'notifications.markRead', error);
  }
  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function DELETE(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();
  const limited = await enforceRateLimit(request, {
    name: 'notifications-clear',
    limit: 20,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;
  try {
    await clearNotifications(userId);
  } catch (error) {
    return apiError(request, 'notifications.clear', error);
  }
  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } });
}
