import { getUserId, unauthorized } from '@/server/auth';
import { parseJsonBody } from '@/server/body';
import { apiError } from '@/server/log';
import { getMyProfile, ensureProfile } from '@/server/community';
import { getSql } from '@/server/db';
import { invalidateProfile } from '@/server/profile-cache';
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

  let profile: Awaited<ReturnType<typeof getMyProfile>>;
  try {
    profile = await getMyProfile(userId, userId);
  } catch (error) {
    return apiError(request, 'profile.read', error);
  }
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

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  await ensureProfile(userId);
  const sql = getSql();

  const displayName =
    typeof body?.displayName === 'string' ? body.displayName.trim().slice(0, 80) : null;
  const bio = typeof body?.bio === 'string' ? body.bio.trim().slice(0, 280) : null;
  const avatarUrl = body?.avatarUrl === undefined ? null : readAvatarUrl(body.avatarUrl);
  // A non-empty but invalid avatar URL must fail loudly instead of silently
  // keeping the old avatar while returning 200.
  if (typeof body?.avatarUrl === 'string' && body.avatarUrl.trim() && avatarUrl === null) {
    return Response.json(
      { error: 'Avatar must be a valid HTTPS image URL.' },
      { status: 400 },
    );
  }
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
    return apiError(request, 'profile.update', error);
  }

  await invalidateProfile(userId);
  const profile = await getMyProfile(userId, userId);
  return Response.json({ profile }, { headers: { 'Cache-Control': 'private, no-store' } });
}
