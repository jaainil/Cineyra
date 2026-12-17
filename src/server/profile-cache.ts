import { cacheGet, cacheIncrement } from '@/lib/redis';

export const PROFILE_CACHE_TTL_SECONDS = 5 * 60;
export const PROFILE_CACHE_STALE_SECONDS = 60;
const PROFILE_REVISION_TTL_SECONDS = 30 * 24 * 60 * 60;

/**
 * Bumps a user's profile revision. Public profile aggregates are cached in
 * shared Redis and keyed by this revision, so any write that can change a
 * public profile (library, reviews, settings, blocks, profile edits) must call
 * this to invalidate every server instance at once.
 */
export async function invalidateProfile(...userIds: (string | null | undefined)[]) {
  const unique = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (!unique.length) return;
  await Promise.allSettled(
    unique.map((userId) => cacheIncrement(`profile:rev:${userId}`, PROFILE_REVISION_TTL_SECONDS))
  );
}

export async function profileRevision(userId: string) {
  const value = await cacheGet<number>(`profile:rev:${userId}`);
  return Number(value ?? 0);
}
