import { getSql, lockWrite } from '@/server/db';
import { getSettings } from '@/server/settings';
import { getMovieSummary, getShow } from '@/server/tmdb';
import type { MediaKind } from '@/types/movie';

export const REMINDER_LEADS = [0, 1, 3, 7, 14] as const;
export type ReminderLead = (typeof REMINDER_LEADS)[number];

export type ReleaseReminder = {
  movieId: number;
  mediaType: MediaKind;
  title: string;
  posterPath: string | null;
  releaseDate: string;
  leadDays: number;
  createdAt: string;
};

function mapReminder(row: Record<string, unknown>): ReleaseReminder {
  return {
    movieId: Number(row.movie_id),
    mediaType: row.media_type === 'tv' ? 'tv' : 'movie',
    title: String(row.title),
    posterPath: row.poster_path ? String(row.poster_path) : null,
    releaseDate: String(row.release_date).slice(0, 10),
    leadDays: Number(row.lead_days),
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

export async function getReleaseReminders(userId: string): Promise<ReleaseReminder[]> {
  const rows = await getSql()`
    select movie_id, media_type, title, poster_path, release_date, lead_days, created_at
    from public.release_reminders where user_id = ${userId}::uuid
    order by release_date, title
  `;
  return rows.map(mapReminder);
}

function daysBetween(from: string, to: string) {
  return Math.round(
    (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000
  );
}

/** The next dated release for a series: premiere, next episode, or upcoming season. */
function nextShowReleaseDate(show: NonNullable<Awaited<ReturnType<typeof getShow>>>, today: string) {
  return [
    show.releaseDate,
    show.nextEpisodeToAir?.airDate ?? null,
    ...show.seasons.map((season) => season.airDate),
  ]
    .filter((date): date is string => !!date && date > today)
    .sort()[0] ?? null;
}

export async function saveReleaseReminder(
  userId: string,
  input: { movieId: number; mediaType: MediaKind; leadDays: ReminderLead },
): Promise<ReleaseReminder | null> {
  const today = new Date().toISOString().slice(0, 10);
  let releaseDate: string | null = null;
  let title = '';
  let posterPath: string | null = null;

  if (input.mediaType === 'tv') {
    const show = await getShow(input.movieId);
    if (show) {
      releaseDate = nextShowReleaseDate(show, today);
      title = show.title;
      posterPath = show.posterPath ?? null;
    }
  } else {
    const movie = await getMovieSummary(input.movieId);
    releaseDate = movie?.releaseDate && movie.releaseDate > today ? movie.releaseDate : null;
    title = movie?.title ?? '';
    posterPath = movie?.posterPath ?? null;
  }

  if (
    !releaseDate ||
    !title ||
    input.leadDays >= daysBetween(today, releaseDate)
  ) return null;

  const summary = { title, posterPath, releaseDate };

  const rows = await getSql()`
    insert into public.release_reminders (
      user_id, movie_id, media_type, title, poster_path, release_date, lead_days, updated_at
    ) values (
      ${userId}::uuid, ${input.movieId}, ${input.mediaType}, ${summary.title}, ${summary.posterPath},
      ${summary.releaseDate}, ${input.leadDays}, now()
    )
    on conflict (user_id, movie_id, media_type) do update set
      title = excluded.title,
      poster_path = excluded.poster_path,
      release_date = excluded.release_date,
      lead_days = excluded.lead_days,
      updated_at = now()
    returning movie_id, media_type, title, poster_path, release_date, lead_days, created_at
  `;
  return rows[0] ? mapReminder(rows[0]) : null;
}

export async function deleteReleaseReminder(userId: string, movieId: number, mediaType: MediaKind) {
  const rows = await getSql()`
    delete from public.release_reminders
    where user_id = ${userId}::uuid and movie_id = ${movieId} and media_type = ${mediaType}
    returning movie_id
  `;
  return rows.length > 0;
}

/**
 * Turns reminders whose lead time has arrived into one in-app notification.
 * Runs on demand for the signed-in user, so no external scheduler is required.
 */
export async function materializeReleaseReminders(userId: string) {
  const settings = await getSettings(userId);
  if (!settings.releaseReminders) return;

  const sql = getSql();
  // Serialize per user: this runs on (read) notification polls, and two
  // concurrent polls would otherwise both pass the NOT EXISTS check and
  // insert duplicate reminders.
  await sql.transaction([lockWrite(sql, `release-reminders:${userId}`), sql`
    with due as (
      select r.movie_id, r.media_type, r.title, r.release_date, r.lead_days
      from public.release_reminders r
      where r.user_id = ${userId}::uuid
        and r.release_date - r.lead_days <= current_date
        and r.release_date >= current_date
        and not exists (
          select 1 from public.notifications n
          where n.user_id = r.user_id and n.type = 'release_reminder'
            and n.movie_id = r.movie_id and n.media_type = r.media_type
        )
    )
    insert into public.notifications (user_id, type, movie_id, media_type, title, body)
    select ${userId}::uuid, 'release_reminder', movie_id, media_type, title,
      case
        when release_date = current_date then title || ' is out today.'
        when lead_days = 0 then title || ' is out in ' || (release_date - current_date)::text || ' days.'
        else title || ' releases on ' || to_char(release_date, 'DD Mon YYYY') || '.'
      end
    from due
    on conflict (user_id, movie_id, media_type) where type = 'release_reminder' do nothing
  `]);
}
