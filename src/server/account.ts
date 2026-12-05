import { getSql } from '@/server/db';

/** Deletes the app profile (cascading app data) and best-effort deletes the auth identity. */
export async function deleteAccount(userId: string) {
  const sql = getSql();
  let authDeleted = false;

  try {
    // Managed Auth normally owns this schema. The identity delete is best effort.
    await sql`delete from neon_auth."user" where id = ${userId}::uuid`;
    authDeleted = true;
  } catch (error) {
    console.error('[account] auth identity delete failed; deleting app data only', error);
  }

  if (!authDeleted) {
    await sql`delete from public.profiles where id = ${userId}::uuid`;
  }

  await sql`
    insert into public.account_deletions (user_id, auth_deleted)
    values (${userId}::uuid, ${authDeleted})
    on conflict (user_id) do update set auth_deleted = excluded.auth_deleted, deleted_at = now()
  `;

  return { authDeleted };
}

/** A portable JSON export of everything Cineyra stores for a user. */
export async function exportAccount(userId: string) {
  const sql = getSql();
  const [profileRows, entryRows, reviewRows, preferenceRows, notificationRows, tagRows, feedbackRows] =
    await Promise.all([
      sql`
        select id, username, display_name, bio, avatar_url, created_at
        from public.profiles where id = ${userId}::uuid
      `,
      sql`
        select movie_id, media_type, title, poster_path, release_date, status, rating,
               favorite, watched_at, runtime_minutes, ticket, created_at, updated_at
        from public.entries where user_id = ${userId}::uuid order by created_at
      `,
      sql`
        select movie_id, media_type, title, poster_path, release_date, rating, body,
               genre_ratings, vibes, verdict, status, created_at, updated_at
        from public.reviews where user_id = ${userId}::uuid order by created_at
      `,
      sql`
        select industries, languages, genres, directors, moods, country,
               onboarding_completed, discovery_level, updated_at
        from public.user_preferences where user_id = ${userId}::uuid
      `,
      sql`
        select type, movie_id, media_type, title, body, read_at, created_at
        from public.notifications where user_id = ${userId}::uuid order by created_at
      `,
      sql`
        select rt.review_id, rt.status, rt.created_at
        from public.review_tags rt where rt.user_id = ${userId}::uuid order by rt.created_at
      `,
      sql`
        select movie_id, action, surface, context, created_at
        from public.recommendation_feedback
        where user_id = ${userId}::uuid order by created_at
      `,
    ]);

  return {
    exportedAt: new Date().toISOString(),
    profile: profileRows[0] ?? null,
    entries: entryRows,
    reviews: reviewRows,
    preferences: preferenceRows[0] ?? null,
    notifications: notificationRows,
    tags: tagRows,
    recommendationFeedback: feedbackRows,
  };
}
