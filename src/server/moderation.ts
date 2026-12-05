import { getSql, lockWrite } from '@/server/db';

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
  const query = sql`
    with target as (
      select r.id, r.user_id
      from public.reviews r
      where r.id = ${input.reviewId ?? null}::bigint
        and r.user_id <> ${input.reporterId}::uuid
        and public.can_view_community_review(r.user_id, ${input.reporterId}::uuid, r.status)
    ), duplicate as (
      select 1 from public.reports
      where review_id = ${input.reviewId ?? null}::bigint and reporter_id = ${input.reporterId}::uuid
    ), inserted as (
      insert into public.reports (reporter_id, review_id, target_user_id, reason, details)
      select ${input.reporterId}::uuid, target.id, target.user_id, ${input.reason}, ${input.details ?? null}
      from target
      union all
      select ${input.reporterId}::uuid, null::bigint, p.id, ${input.reason}, ${input.details ?? null}
      from public.profiles p
      where ${input.reviewId ?? null}::bigint is null and p.id = ${input.targetUserId ?? null}::uuid
        and public.can_view_community_profile(p.id, ${input.reporterId}::uuid)
      on conflict (reporter_id, review_id) where review_id is not null do nothing
      returning id, review_id
    ), threshold as (
      select i.id as report_id, i.review_id,
        (select count(*) from public.reports p where p.review_id = i.review_id and p.status = 'open') + 1 >= 5 as hide
      from inserted i where i.review_id is not null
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
