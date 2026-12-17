#!/usr/bin/env node
/**
 * Retries managed-auth identity removal for accounts whose initial deletion
 * attempt failed. App data is already removed by deleteAccount; this job only
 * clears the auth identity and updates account_deletions retry metadata.
 */
import { neon } from '@neondatabase/serverless';
import { writeFile } from 'node:fs/promises';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not configured. Run with --env-file=.env.local.');
  process.exit(1);
}
const sql = neon(url);
const batchSize = Math.min(Math.max(Number(process.env.DELETION_RETRY_BATCH ?? 100) || 100, 1), 500);

function sanitize(message) {
  return String(message ?? '')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/postgres(?:ql)?:\/\/[^@\s]+@/gi, 'postgresql://[redacted]@')
    .slice(0, 500);
}

const pending = await sql`
  select user_id, attempts
  from public.account_deletions
  where not auth_deleted
    and (next_attempt_at is null or next_attempt_at <= now())
  order by deleted_at
  limit ${batchSize}
`;

let removed = 0;
let failed = 0;
for (const row of pending) {
  const userId = row.user_id;
  const attempts = Number(row.attempts ?? 0) + 1;
  try {
    await sql`delete from neon_auth."user" where id = ${userId}::uuid`;
    await sql`
      update public.account_deletions
      set auth_deleted = true,
          auth_deleted_at = coalesce(auth_deleted_at, now()),
          attempts = ${attempts},
          last_attempt_at = now(),
          last_error = null,
          next_attempt_at = null
      where user_id = ${userId}::uuid
    `;
    removed += 1;
  } catch (error) {
    const delayMinutes = Math.min(5 * 2 ** Math.min(attempts, 8), 24 * 60);
    const message = sanitize(error instanceof Error ? error.message : String(error));
    await sql`
      update public.account_deletions
      set attempts = ${attempts},
          last_attempt_at = now(),
          last_error = ${message},
          next_attempt_at = now() + (${delayMinutes} * interval '1 minute')
      where user_id = ${userId}::uuid
    `;
    failed += 1;
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  attempted: pending.length,
  removed,
  failed,
};
const target = process.env.REMINDER_REPORT_PATH;
if (target) await writeFile(target, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
