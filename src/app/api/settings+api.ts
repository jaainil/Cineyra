import { getUserId, unauthorized } from '@/server/auth';
import { parseJsonBody } from '@/server/body';
import { enforceRateLimit } from '@/server/rate-limit';
import { getSettings, saveSettings, type UserSettings } from '@/server/settings';

export async function GET(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();
  const limited = await enforceRateLimit(request, {
    name: 'settings-read', limit: 120, windowSeconds: 60, userId,
  });
  if (limited) return limited;
  const settings = await getSettings(userId);
  return Response.json({ settings }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function PATCH(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'settings',
    limit: 60,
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

  const raw = body as Record<string, unknown>;
  const input: Partial<UserSettings> = {};
  if (raw.profileVisibility === 'public' || raw.profileVisibility === 'private') {
    input.profileVisibility = raw.profileVisibility;
  }
  if (typeof raw.allowTagging === 'boolean') input.allowTagging = raw.allowTagging;
  if (typeof raw.showWatchTime === 'boolean') input.showWatchTime = raw.showWatchTime;
  if (typeof raw.emailNotifications === 'boolean') {
    input.emailNotifications = raw.emailNotifications;
  }
  if (typeof raw.taggingNotifications === 'boolean') {
    input.taggingNotifications = raw.taggingNotifications;
  }
  if (typeof raw.releaseReminders === 'boolean') {
    input.releaseReminders = raw.releaseReminders;
  }

  const settings = await saveSettings(userId, input);
  return Response.json({ settings });
}
