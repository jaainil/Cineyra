import { getUserId, unauthorized } from '@/server/auth';
import { getMyProfile, ensureProfile } from '@/server/community';
import { getSql } from '@/server/db';
import { enforceRateLimit } from '@/server/rate-limit';
import { readAvatarUrl } from '@/server/validation';

export async function GET(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'profile-read',
    limit: 120,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;

  const profile = await getMyProfile(userId, userId);
  if (!profile) return Response.json({ error: 'Profile not found' }, { status: 404 });
  return Response.json({ profile }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function PATCH(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'profile-write',
    limit: 30,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;

  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  await ensureProfile(userId);
  const sql = getSql();

  const displayName =
    typeof body?.displayName === 'string' ? body.displayName.trim().slice(0, 80) : null;
  const bio = typeof body?.bio === 'string' ? body.bio.trim().slice(0, 280) : null;
  const avatarUrl = body?.avatarUrl === undefined ? null : readAvatarUrl(body.avatarUrl);
  const username =
    typeof body?.username === 'string' ? body.username.trim().toLowerCase() : null;

  if (displayName !== null && displayName.length === 0) {
    return Response.json({ error: 'Display name cannot be empty' }, { status: 400 });
  }

  if (username !== null && !/^[a-z0-9_]{3,24}$/.test(username)) {
    return Response.json(
      { error: 'Usernames are 3–24 characters: lowercase letters, numbers and underscores.' },
      { status: 400 }
    );
  }

  try {
    await sql`
      update public.profiles set
        display_name = coalesce(${displayName}, display_name),
        bio = coalesce(${bio}, bio),
        avatar_url = coalesce(${avatarUrl}, avatar_url),
        username = coalesce(${username}, username)
      where id = ${userId}::uuid
    `;
  } catch (error: any) {
    if (error?.code === '23505') {
      return Response.json({ error: 'That username is already taken.' }, { status: 409 });
    }
    throw error;
  }

  const profile = await getMyProfile(userId, userId);
  return Response.json({ profile });
}
