import { getUserId, unauthorized } from '@/server/auth';
import { parseJsonBody } from '@/server/body';
import { apiError } from '@/server/log';
import {
  isUuid,
  reportContent,
  REPORT_REASONS,
  ReportLimitError,
  type ReportReason,
} from '@/server/moderation';
import { enforceRateLimit } from '@/server/rate-limit';
import { getSql, lockWrite } from '@/server/db';

function isAdmin(userId: string) {
  // JWT `sub` casing isn't guaranteed; compare case-insensitively so an
  // uppercase UUID pasted into ADMIN_USER_IDS still matches.
  return (process.env.ADMIN_USER_IDS ?? '')
    .split(',')
    .map((id: string) => id.trim().toLowerCase())
    .filter(Boolean)
    .includes(userId.toLowerCase());
}

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'reports',
    limit: 10,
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
  const reviewId = raw.reviewId === undefined || raw.reviewId === null ? null : Number(raw.reviewId);
  const targetUserId = typeof raw.targetUserId === 'string' ? raw.targetUserId : null;

  if (reviewId !== null && (!Number.isSafeInteger(reviewId) || reviewId < 1)) {
    return Response.json({ error: 'Invalid reviewId' }, { status: 400 });
  }
  if (targetUserId && !isUuid(targetUserId)) {
    return Response.json({ error: 'Invalid targetUserId' }, { status: 400 });
  }
  if (!reviewId && !targetUserId) {
    return Response.json({ error: 'Report a review or a user' }, { status: 400 });
  }
  if (targetUserId === userId) {
    return Response.json({ error: 'You cannot report yourself' }, { status: 400 });
  }

  const reason: ReportReason = REPORT_REASONS.includes(raw.reason as ReportReason)
    ? (raw.reason as ReportReason)
    : 'other';
  const details = typeof raw.details === 'string' ? raw.details.trim().slice(0, 1000) : null;

  try {
    const result = await reportContent({ reporterId: userId, reviewId, targetUserId, reason, details });
    return result
      ? Response.json(result, { status: 201, headers: { 'Cache-Control': 'private, no-store' } })
      : Response.json({ error: 'Report target not found' }, { status: 404 });
  } catch (error) {
    if (error instanceof ReportLimitError) {
      return Response.json(
        { error: error.message, code: 'report_limit' },
        { status: 429, headers: { 'Retry-After': '3600', 'Cache-Control': 'no-store' } },
      );
    }
    return apiError(request, 'reports.create', error);
  }
}

/** Minimal admin queue; set ADMIN_USER_IDS to a comma-separated list of user ids. */
export async function GET(request: Request) {
  const userId = await getUserId(request);
  if (!userId || !isAdmin(userId)) {
    return Response.json({ error: 'Not found' }, { status: 404 });
  }
  const limited = await enforceRateLimit(request, {
    name: 'reports-admin-read', limit: 60, windowSeconds: 60, userId,
  });
  if (limited) return limited;

  const sql = getSql();
  try {
    const rows = await sql`
      select r.id, r.reason, r.details, r.status, r.created_at,
             r.review_id, r.target_user_id,
             p.username as reporter_username,
             rev.title as review_title, rev.status as review_status, rev.body as review_body
      from public.reports r
      left join public.profiles p on p.id = r.reporter_id
      left join public.reviews rev on rev.id = r.review_id
      where r.status = 'open'
      order by r.created_at desc
      limit 100
    `;
    return Response.json({ reports: rows }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(request, 'reports.adminRead', error);
  }
}

export async function PATCH(request: Request) {
  const userId = await getUserId(request);
  if (!userId || !isAdmin(userId)) {
    return Response.json({ error: 'Not found' }, { status: 404 });
  }
  const limited = await enforceRateLimit(request, {
    name: 'reports-admin-write', limit: 60, windowSeconds: 60, userId,
  });
  if (limited) return limited;

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const reportId = Number((body as Record<string, unknown> | null)?.reportId);
  const action = (body as Record<string, unknown> | null)?.action;
  if (!Number.isSafeInteger(reportId) || reportId < 1 ||
      (action !== 'hide' && action !== 'remove' && action !== 'dismiss')) {
    return Response.json({ error: 'Invalid moderation action' }, { status: 400 });
  }

  try {
    const sql = getSql();
    const rows = await sql`
      select review_id from public.reports where id = ${reportId} limit 1
    `;
    if (!rows[0]) return Response.json({ error: 'Report not found' }, { status: 404 });
    const reviewId = rows[0].review_id;
    if (!reviewId && action !== 'dismiss') {
      return Response.json({ error: 'This report does not target a review' }, { status: 400 });
    }

    const query = sql`
      with resolved as (
        update public.reports
        set status = ${action === 'dismiss' ? 'dismissed' : 'reviewed'}, reviewed_at = now()
        where id = ${reportId} and status = 'open'
        returning id, review_id
      ), moderated as (
        update public.reviews r
        set status = ${action === 'remove' ? 'removed' : 'hidden'},
            moderated_at = now(), moderated_by = ${userId}::uuid
        from resolved p
        where r.id = p.review_id and ${action} <> 'dismiss' and r.status <> 'removed'
      )
      insert into public.review_moderation_actions (review_id, report_id, moderator_id, action)
      select review_id, id, ${userId}::uuid, ${action} from resolved
      returning id
    `;
    const result = reviewId
      ? (await sql.transaction([lockWrite(sql, `review:${reviewId}`), query]))[1]
      : await query;
    return result.length
      ? Response.json({ ok: true })
      : Response.json({ error: 'Report has already been resolved' }, { status: 409 });
  } catch (error) {
    return apiError(request, 'reports.adminUpdate', error);
  }
}
