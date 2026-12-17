import { getSql } from '@/server/db';
import { logWarn, redactString } from '@/server/log';

const RETRY_BASE_MS = 5 * 60 * 1000;
const MAX_ERROR_LENGTH = 500;

function nextAttemptIso(attempts: number) {
  const delay = Math.min(RETRY_BASE_MS * 2 ** Math.min(attempts, 8), 24 * 60 * 60 * 1000);
  return new Date(Date.now() + delay).toISOString();
}

function safeError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return redactString(message).slice(0, MAX_ERROR_LENGTH);
}

/** Deletes the app profile (cascading app data) and best-effort deletes the auth identity. */
export async function deleteAccount(userId: string) {
  const sql = getSql();
  const tombstone = (
    authDeleted: boolean,
    lastError: string | null = null,
    nextAttemptAt: string | null = null,
  ) => sql`
    insert into public.account_deletions (
      user_id, auth_deleted, attempts, last_attempt_at, last_error,
      next_attempt_at, auth_deleted_at
    )
    values (
      ${userId}::uuid, ${authDeleted}, 1, now(), ${lastError},
      ${nextAttemptAt}::timestamptz, case when ${authDeleted} then now() else null end
    )
    on conflict (user_id) do update set
      auth_deleted = public.account_deletions.auth_deleted or excluded.auth_deleted,
      attempts = public.account_deletions.attempts + 1,
      last_attempt_at = now(),
      last_error = case when excluded.auth_deleted then null else excluded.last_error end,
      next_attempt_at = case when excluded.auth_deleted then null else excluded.next_attempt_at end,
      auth_deleted_at = case
        when excluded.auth_deleted then coalesce(public.account_deletions.auth_deleted_at, now())
        else public.account_deletions.auth_deleted_at end,
      deleted_at = case
        when excluded.auth_deleted then public.account_deletions.deleted_at
        else now() end
  `;

  let lastError = 'Auth identity deletion failed; scheduled for retry.';
  try {
    // Managed Auth normally owns this schema. The identity delete is best effort.
    await sql.transaction([
      sql`delete from neon_auth."user" where id = ${userId}::uuid`,
      tombstone(true),
    ]);
    return { authDeleted: true };
  } catch (error) {
    lastError = safeError(error) || lastError;
    logWarn('account.delete.auth_pending', { reason: lastError });
  }
  // These rows reference the auth user directly. If the managed identity
  // cannot be removed, delete the app data and block further app access.
  await sql.transaction([
    sql`delete from public.release_reminders where user_id = ${userId}::uuid`,
    sql`delete from public.recommendation_impressions where user_id = ${userId}::uuid`,
    sql`delete from public.recommendation_feedback where user_id = ${userId}::uuid`,
    sql`delete from public.user_events where user_id = ${userId}::uuid`,
    sql`delete from public.tv_episodes_watched where user_id = ${userId}::uuid`,
    sql`delete from public.entries where user_id = ${userId}::uuid`,
    sql`delete from public.review_likes where user_id = ${userId}::uuid`,
    sql`delete from public.review_tags where user_id = ${userId}::uuid`,
    sql`delete from public.notifications where user_id = ${userId}::uuid or actor_id = ${userId}::uuid`,
    sql`delete from public.reviews where user_id = ${userId}::uuid`,
    sql`update public.reviews set moderated_by = null where moderated_by = ${userId}::uuid`,
    sql`delete from public.blocks where blocker_id = ${userId}::uuid or blocked_id = ${userId}::uuid`,
    sql`delete from public.reports where reporter_id = ${userId}::uuid or target_user_id = ${userId}::uuid`,
    sql`update public.review_moderation_actions set moderator_id = null where moderator_id = ${userId}::uuid`,
    sql`delete from public.user_preferences where user_id = ${userId}::uuid`,
    sql`delete from public.user_settings where user_id = ${userId}::uuid`,
    sql`delete from public.ai_usage where user_id = ${userId}::uuid`,
    sql`delete from public.rate_limits where bucket like ${`%:user:${userId}`}`,
    sql`delete from public.profiles where id = ${userId}::uuid`,
    tombstone(false, lastError, nextAttemptIso(1)),
  ]);

  return { authDeleted: false };
}

/** A consistent export of account and product data. Excludes credentials, sessions and internal abuse records. */
export async function exportAccount(userId: string) {
  const sql = getSql();
  const [identity, profile, entries, reviews, preferences, notifications, tags, recommendationFeedback,
    episodes, settings, likes, blocks, starterFilms, impressions, reports, reminders] = await sql.transaction([
      sql`
        select id, email, name, "emailVerified", "createdAt"
        from neon_auth."user" where id = ${userId}::uuid
      `,
      sql`
        select id, username, display_name, bio, avatar_url, created_at
        from public.profiles where id = ${userId}::uuid
      `,
      sql`
        select movie_id, media_type, title, poster_path, release_date, status, rating,
               favorite, watched_at, runtime_minutes, tv_manually_watched, created_at, updated_at
        from public.entries where user_id = ${userId}::uuid order by created_at, id
      `,
      sql`
        select id, movie_id, media_type, title, poster_path, release_date, rating, body,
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
      sql`
        select show_id, season, episode, watched_at, runtime_minutes
        from public.tv_episodes_watched where user_id = ${userId}::uuid order by show_id, season, episode
      `,
      sql`
        select profile_visibility, allow_tagging, show_watch_time, email_notifications,
               tagging_notifications, release_reminders, updated_at
        from public.user_settings where user_id = ${userId}::uuid
      `,
      sql`select review_id, created_at from public.review_likes where user_id = ${userId}::uuid order by created_at`,
      sql`select blocked_id, created_at from public.blocks where blocker_id = ${userId}::uuid order by created_at`,
      sql`
        select metadata as movie_ids, created_at from public.user_events
        where user_id = ${userId}::uuid and event_type = 'starter_films' order by created_at, id
      `,
      sql`
        select request_id, movie_id, rail_key, position, model_version, shown_at
        from public.recommendation_impressions where user_id = ${userId}::uuid order by shown_at, id
      `,
      sql`
        select review_id, target_user_id, reason, details, status, created_at, reviewed_at
        from public.reports where reporter_id = ${userId}::uuid order by created_at, id
      `,
      sql`
        select movie_id, media_type, title, poster_path, release_date, lead_days, created_at, updated_at
        from public.release_reminders where user_id = ${userId}::uuid order by release_date, movie_id
      `,
    ], { readOnly: true, isolationLevel: 'RepeatableRead' });

  return {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    account: identity[0] ?? null,
    profile: profile[0] ?? null,
    entries,
    reviews,
    preferences: preferences[0] ?? null,
    notifications,
    tags,
    recommendationFeedback,
    episodes,
    settings: settings[0] ?? null,
    likes,
    blocks,
    starterFilms,
    recommendationImpressions: impressions,
    reports,
    reminders,
  };
}
