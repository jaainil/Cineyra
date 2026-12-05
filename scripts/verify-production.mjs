import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL);
const [row] = await sql`
  select
    (select count(*)::int from public.reviews where status = 'hidden') as hidden_reviews,
    (select count(*)::int from public.reviews where status = 'removed') as removed_reviews,
    (select count(*)::int from public.reports where status = 'open') as open_reports,
    (select count(*)::int from public.profiles) as profiles
`;
const reminderSettings = await sql`
  select count(*) filter (where release_reminders)::int as reminders_on,
         count(*) filter (where tagging_notifications)::int as tags_on
  from public.user_settings
`;
console.log(JSON.stringify({ moderation: row, reminderSettings: reminderSettings[0] }, null, 2));
