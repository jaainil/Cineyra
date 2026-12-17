import { getSql, lockWrite } from '@/server/db';
import { invalidateProfile } from '@/server/profile-cache';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const REPORT_REASONS = [
  'harassment',
  'hate',
  'sexual',
  'violence',
  'spam',
  'spoiler',
  'other',
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

export class ReportLimitError extends Error {
  constructor(message = 'Too many reports. Try again later.') {
    super(message);
    this.name = 'ReportLimitError';
  }
}

export type ReportInput = {
  reporterId: string;
  reviewId?: number | null;
  targetUserId?: string | null;
  reason: ReportReason;
  details?: string | null;
};

/** Records a report and auto-hides a review once it crosses the community threshold. */
export async function reportContent(input: ReportInput) {
  if (!input.reviewId && !input.targetUserId) {
    throw new Error('A review or user is required');
  }
  if (input.targetUserId && input.targetUserId === input.reporterId) {
    throw new Error('You cannot report yourself');
  }

  const sql = getSql();

  // A single account cannot mass-report: cap reports per rolling day in the
  // database as a backstop to the Redis rate limiter (and for direct service
  // callers). New accounts get a tighter budget than established accounts.
  const recentRows = await sql`
    select
      count(*) filter (where created_at > now() - interval '24 hours')::int as day_count,
      (select "createdAt" <= now() - interval '7 days' from neon_auth."user" where id = ${input.reporterId}::uuid) as trusted
    from public.reports
    where reporter_id = ${input.reporterId}::uuid
  `;
  const recent = recentRows[0] as { day_count?: number; trusted?: boolean } | undefined;
  const dailyCap = recent?.trusted === true ? 30 : 8;
  if (Number(recent?.day_count ?? 0) >= dailyCap) throw new ReportLimitError();

  const query = sql`
    with target as (
      select r.id, r.user_id
      from public.reviews r
      where r.id = ${input.reviewId ?? null}::bigint
        and r.user_id <> ${input.reporterId}::uuid
        and public.can_view_community_review(r.user_id, ${input.reporterId}::uuid, r.status)
    ), duplicate as (
      select 1 from public.reports
      where reporter_id = ${input.reporterId}::uuid
        and (
          (review_id = ${input.reviewId ?? null}::bigint and review_id is not null)
          or (review_id is null and target_user_id = ${input.targetUserId ?? null}::uuid)
        )
    ), inserted as (
      insert into public.reports (reporter_id, review_id, target_user_id, reason, details)
      select ${input.reporterId}::uuid, target.id, target.user_id, ${input.reason}, ${input.details ?? null}
      from target
      union all
      select ${input.reporterId}::uuid, null::bigint, p.id, ${input.reason}, ${input.details ?? null}
      from public.profiles p
      where ${input.reviewId ?? null}::bigint is null and p.id = ${input.targetUserId ?? null}::uuid
        and public.can_view_community_profile(p.id, ${input.reporterId}::uuid)
        and not exists (
          select 1 from public.reports r
          where r.reporter_id = ${input.reporterId}::uuid
            and r.review_id is null and r.target_user_id = p.id
        )
      on conflict (reporter_id, review_id) where review_id is not null do nothing
      returning id, review_id, reporter_id
    ), threshold as (
      select i.id as report_id, i.review_id,
        (
          select count(distinct p.reporter_id) >= 3
             and coalesce(sum(case when u."createdAt" <= now() - interval '7 days' then 2 else 1 end), 0)
               + case when iu."createdAt" <= now() - interval '7 days' then 2 else 1 end >= 5
          from public.reports p
          join neon_auth."user" u on u.id = p.reporter_id
          where p.review_id = i.review_id and p.status = 'open'
        ) as hide
      from inserted i
      join neon_auth."user" iu on iu.id = i.reporter_id
      where i.review_id is not null
    ), updated as (
      update public.reviews r
      set report_count = r.report_count + 1,
          status = case when t.hide then 'hidden' else r.status end,
          moderated_at = case when t.hide then now() else r.moderated_at end
      from threshold t
      where r.id = t.review_id
      returning r.id, t.report_id, t.hide
    ), audited as (
      insert into public.review_moderation_actions (review_id, report_id, action)
      select id, report_id, 'auto_hide' from updated where hide
    )
    select exists(select 1 from inserted) or exists(select 1 from duplicate) as ok
  `;
  const rows = input.reviewId
    ? (await sql.transaction([lockWrite(sql, `review:${input.reviewId}`), query]))[1]
    : await query;
  return rows[0]?.ok === true ? { ok: true } : null;
}

export async function setBlock(blockerId: string, blockedId: string, blocked?: boolean) {
  if (blockerId === blockedId) throw new Error('You cannot block yourself');
  const sql = getSql();
  const [, rows] = await sql.transaction([
    lockWrite(sql, `block:${blockerId}:${blockedId}`),
    sql`
      with target as (
        select id from public.profiles where id = ${blockedId}::uuid
      ), desired as (
        select id, coalesce(${blocked ?? null}::boolean, not exists (
          select 1 from public.blocks where blocker_id = ${blockerId}::uuid and blocked_id = target.id
        )) as blocked from target
      ), removed as (
        delete from public.blocks b using desired d
        where b.blocker_id = ${blockerId}::uuid and b.blocked_id = d.id and not d.blocked
      ), added as (
        insert into public.blocks (blocker_id, blocked_id)
        select ${blockerId}::uuid, id from desired where blocked on conflict do nothing
      )
      select blocked from desired
    `,
  ]);
  if (rows[0]) await invalidateProfile(blockerId, blockedId);
  return rows[0] ? { blocked: rows[0].blocked === true } : null;
}

export async function listBlockedUsers(blockerId: string) {
  const sql = getSql();
  const rows = await sql`
    select p.id, p.username, p.display_name, p.avatar_url, b.created_at
    from public.blocks b
    join public.profiles p on p.id = b.blocked_id
    where b.blocker_id = ${blockerId}::uuid
    order by b.created_at desc
  `;
  return rows.map((row) => ({
    id: String(row.id),
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url ?? null,
    blockedAt: new Date(row.created_at).toISOString(),
  }));
}

/** True when either user has blocked the other. */
export async function isBlockedPair(a: string, b: string) {
  const sql = getSql();
  const rows = await sql`
    select 1 from public.blocks
    where (blocker_id = ${a}::uuid and blocked_id = ${b}::uuid)
       or (blocker_id = ${b}::uuid and blocked_id = ${a}::uuid)
    limit 1
  `;
  return rows.length > 0;
}
