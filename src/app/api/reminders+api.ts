import { getUserId, unauthorized } from '@/server/auth';
import { parseJsonBody } from '@/server/body';
import { apiError } from '@/server/log';
import { enforceRateLimit } from '@/server/rate-limit';
import { readMediaType } from '@/server/validation';
import {
  deleteReleaseReminder,
  getReleaseReminders,
  REMINDER_LEADS,
  saveReleaseReminder,
  type ReminderLead,
} from '@/server/release-reminders';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();
  const limited = await enforceRateLimit(request, {
    name: 'reminders-read', limit: 120, windowSeconds: 60, userId,
  });
  if (limited) return limited;
  try {
    return Response.json({ reminders: await getReleaseReminders(userId) }, { headers: NO_STORE });
  } catch (error) {
    return apiError(request, 'reminders.read', error);
  }
}

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();
  const limited = await enforceRateLimit(request, {
    name: 'reminders-write', limit: 60, windowSeconds: 60, userId,
  });
  if (limited) return limited;

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const movieId = Number(body?.movieId);
  const leadDays = Number(body?.leadDays);
  if (!Number.isSafeInteger(movieId) || movieId < 1 || movieId > 2147483647 ||
      !REMINDER_LEADS.includes(leadDays as ReminderLead)) {
    return Response.json(
      { error: `leadDays must be one of ${REMINDER_LEADS.join(', ')}` },
      { status: 400 },
    );
  }
  const mediaType = readMediaType(body?.mediaType);
  if (!mediaType) {
    return Response.json({ error: 'mediaType must be movie or tv' }, { status: 400 });
  }
  let reminder: Awaited<ReturnType<typeof saveReleaseReminder>>;
  try {
    reminder = await saveReleaseReminder(userId, {
      movieId,
      mediaType,
      leadDays: leadDays as ReminderLead,
    });
  } catch (error) {
    // saveReleaseReminder resolves the title via TMDB, which throws on
    // outage — surface a structured 5xx instead of a framework 500.
    return apiError(request, 'reminders.create', error);
  }
  if (!reminder) {
    return Response.json(
      { error: 'Choose an upcoming release and a reminder time that is still in the future.' },
      { status: 422 },
    );
  }
  return Response.json({ reminder }, { headers: NO_STORE });
}

export async function DELETE(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();
  const limited = await enforceRateLimit(request, {
    name: 'reminders-delete', limit: 60, windowSeconds: 60, userId,
  });
  if (limited) return limited;
  const url = new URL(request.url);
  const movieId = Number(url.searchParams.get('movieId'));
  if (!Number.isSafeInteger(movieId) || movieId < 1) {
    return Response.json({ error: 'movieId is required' }, { status: 400 });
  }
  const mediaType = readMediaType(url.searchParams.get('mediaType'));
  if (!mediaType) {
    return Response.json({ error: 'mediaType must be movie or tv' }, { status: 400 });
  }
  try {
    const removed = await deleteReleaseReminder(userId, movieId, mediaType);
    return Response.json({ removed }, { headers: NO_STORE });
  } catch (error) {
    return apiError(request, 'reminders.delete', error);
  }
}
