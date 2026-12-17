import { neon } from '@neondatabase/serverless';
import { writeFile } from 'node:fs/promises';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not configured. Run with --env-file=.env.local.');
  process.exit(1);
}
const sql = neon(url);

/**
 * Scheduled entry point for release reminders. The app also materializes on
 * demand when notifications are opened, so this job only needs to be reliable
 * for users who do not open the app.
 */
const rows = await sql`
  with due as (
    select r.user_id, r.movie_id, r.media_type, r.title, r.release_date, r.lead_days
    from public.release_reminders r
    join public.user_settings s on s.user_id = r.user_id
    where coalesce(s.release_reminders, true)
      and r.release_date - r.lead_days <= current_date
      and r.release_date >= current_date
      and not exists (
        select 1 from public.notifications n
        where n.user_id = r.user_id and n.type = 'release_reminder'
          and n.movie_id = r.movie_id and n.media_type = r.media_type
      )
  )
  insert into public.notifications (user_id, type, movie_id, media_type, title, body)
  select user_id, 'release_reminder', movie_id, media_type, title,
    case
      when release_date = current_date then title || ' is out today.'
      when lead_days = 0 then title || ' is out in ' || (release_date - current_date)::text || ' days.'
      else title || ' releases on ' || to_char(release_date, 'DD Mon YYYY') || '.'
    end
  from due
  on conflict (user_id, movie_id, media_type) where type = 'release_reminder' do nothing
  returning id
`;

const report = {
  generatedAt: new Date().toISOString(),
  created: rows.length,
};
const target = process.env.REMINDER_REPORT_PATH;
if (target) await writeFile(target, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
