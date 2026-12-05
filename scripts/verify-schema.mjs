import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL);
const functions = await sql`
  select proname from pg_proc
  where pronamespace = 'public'::regnamespace and proname like 'can_view_community%'
  order by 1
`;
const [audit] = await sql`select count(*)::int as count from public.review_moderation_actions`;
const [tv] = await sql`select count(*)::int as count from public.entries where tv_manually_watched`;
const [reminders] = await sql`select count(*)::int as count from public.release_reminders`;
const columns = await sql`
  select column_name from information_schema.columns
  where table_schema = 'public' and table_name = 'user_settings'
    and column_name in ('tagging_notifications', 'release_reminders')
  order by 1
`;
const indexes = await sql`
  select indexname from pg_indexes
  where schemaname = 'public' and tablename = 'release_reminders' order by 1`;
const plan = await sql`
  explain select movie_id, media_type, title, poster_path, release_date, lead_days, created_at
  from public.release_reminders where user_id = '00000000-0000-0000-0000-000000000000'::uuid
  order by release_date, title
`;
console.log(JSON.stringify({
  functions: functions.map((row) => row.proname),
  auditRows: audit.count,
  manualTvRows: tv.count,
  reminderRows: reminders.count,
  settingsColumns: columns.map((row) => row.column_name),
  indexes: indexes.map((row) => row.indexname),
  plan: plan.map((row) => row['QUERY PLAN']),
}, null, 2));
