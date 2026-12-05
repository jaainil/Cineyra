import { getSql } from '@/server/db';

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
  const inserted = await sql`
    insert into public.reports (reporter_id, review_id, target_user_id, reason, details)
    values (
      ${input.reporterId}::uuid,
      ${input.reviewId ?? null},
      ${input.targetUserId ?? null},
      ${input.reason},
      ${input.details?.slice(0, 1000) ?? null}
    )
    on conflict (reporter_id, review_id) where review_id is not null do nothing
    returning id
  `;

  // Only a new report counts toward auto-hide; repeat reports are ignored.
  if (!inserted.length) return { ok: true };

  if (input.reviewId) {
    await sql`
      update public.reviews
      set report_count = report_count + 1
      where id = ${input.reviewId}
    `;
    await sql`
      update public.reviews
      set status = 'hidden', moderated_at = now()
      where id = ${input.reviewId} and status = 'published' and report_count >= 5
    `;
  }

  return { ok: true };
}

export async function toggleBlock(blockerId: string, blockedId: string) {
  if (blockerId === blockedId) throw new Error('You cannot block yourself');
  const sql = getSql();
  await sql`
    with removed as (
      delete from public.blocks
      where blocker_id = ${blockerId}::uuid and blocked_id = ${blockedId}::uuid
      returning 1
    )
    insert into public.blocks (blocker_id, blocked_id)
    select ${blockerId}::uuid, ${blockedId}::uuid
    where not exists (select 1 from removed)
    on conflict do nothing
  `;
  const rows = await sql`
    select 1 from public.blocks
    where blocker_id = ${blockerId}::uuid and blocked_id = ${blockedId}::uuid
    limit 1
  `;
  return { blocked: rows.length > 0 };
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
