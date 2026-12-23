import { getSql, lockWrite, type Sql } from '@/server/db';
import { invalidateProfile } from '@/server/profile-cache';
import type { Episode, Show, ShowProgress } from '@/types/tv';

const MAX_PROGRESS_LIMIT = 2000;

export async function getTvProgressPage(
  userId: string,
  options: { showId?: number; limit?: number; offset?: number } = {}
): Promise<ShowProgress> {
  const sql = getSql();
  const pageSize = Math.min(
    Math.max(Math.floor(options.limit ?? 500) || 0, 1),
    MAX_PROGRESS_LIMIT
  );
  const skip = Math.max(Math.floor(options.offset ?? 0) || 0, 0);
  const { showId } = options;
  // Fetch one extra row so we can return a next-page offset without a COUNT
  // query. showId scopes the read for the title screen, so a long watch
  // history across many series is never serialized into one response.
  const shows = showId === undefined
    ? await sql`select movie_id as id, title, poster_path as "posterPath", release_date as "releaseDate"
        from public.entries where user_id = ${userId} and media_type = 'tv' order by updated_at desc`
    : await sql`select movie_id as id, title, poster_path as "posterPath", release_date as "releaseDate"
        from public.entries where user_id = ${userId} and media_type = 'tv' and movie_id = ${showId}
        order by updated_at desc`;
  const rows = showId === undefined
    ? await sql`select show_id as "showId", season, episode, watched_at as "watchedAt"
        from public.tv_episodes_watched where user_id = ${userId}
        order by watched_at desc, show_id, season, episode
        limit ${pageSize + 1} offset ${skip}`
    : await sql`select show_id as "showId", season, episode, watched_at as "watchedAt"
        from public.tv_episodes_watched where user_id = ${userId} and show_id = ${showId}
        order by watched_at desc, show_id, season, episode
        limit ${pageSize + 1} offset ${skip}`;
  const hasMore = rows.length > pageSize;
  const episodes = (hasMore ? rows.slice(0, pageSize) : rows) as ShowProgress['episodes'];
  return {
    shows: shows as Show[],
    episodes,
    nextOffset: hasMore ? skip + pageSize : null,
  };
}

export function lockTvEntry(sql: Sql, userId: string, showId: number) {
  return lockWrite(sql, `tv-entry:${userId}:${showId}`);
}

export async function deleteTvEntry(userId: string, showId: number, removeReminder = false) {
  const sql = getSql();
  await sql.transaction([
    lockTvEntry(sql, userId, showId),
    sql`delete from public.tv_episodes_watched where user_id = ${userId}::uuid and show_id = ${showId}`,
    sql`delete from public.entries where user_id = ${userId}::uuid and movie_id = ${showId} and media_type = 'tv'`,
    ...(removeReminder ? [sql`delete from public.release_reminders
      where user_id = ${userId}::uuid and movie_id = ${showId} and media_type = 'tv'`] : []),
  ]);
  await invalidateProfile(userId);
}

export async function saveTvProgress(
  userId: string,
  show: Show,
  watchedAt: string | null,
  season?: number,
  episodes: Episode[] = [],
) {
  const sql = getSql();
  const manuallyWatched = season === undefined;
  await sql.transaction([
    lockTvEntry(sql, userId, show.id),
    sql`
      insert into public.entries (
        user_id, movie_id, media_type, title, poster_path, release_date, status, watched_at, tv_manually_watched
      )
      values (
        ${userId}::uuid, ${show.id}, 'tv', ${show.title}, ${show.posterPath}, ${show.releaseDate},
        'watched', coalesce(${watchedAt}::timestamptz, now()), ${manuallyWatched}
      )
      on conflict (user_id, movie_id, media_type) do update set
        title = excluded.title,
        poster_path = coalesce(excluded.poster_path, entries.poster_path),
        release_date = coalesce(excluded.release_date, entries.release_date),
        status = 'watched',
        watched_at = coalesce(entries.watched_at, excluded.watched_at),
        tv_manually_watched = entries.tv_manually_watched or excluded.tv_manually_watched
    `,
    ...(season === undefined ? [] : [sql`
      insert into public.tv_episodes_watched (user_id, show_id, season, episode, watched_at, runtime_minutes)
      select ${userId}::uuid, ${show.id}, ${season}, aired.number,
        coalesce(${watchedAt}::timestamptz, now()), aired.runtime
      from unnest(${episodes.map((item) => item.number)}::int[],
                  ${episodes.map((item) => item.runtime)}::int[]) as aired(number, runtime)
      on conflict do nothing
    `]),
  ]);
  await invalidateProfile(userId);
}

export async function removeTvEpisodes(userId: string, showId: number, season: number, episodes?: number[]) {
  const sql = getSql();
  await sql.transaction([
    lockTvEntry(sql, userId, showId),
    sql`
      delete from public.tv_episodes_watched
      where user_id = ${userId}::uuid and show_id = ${showId} and season = ${season}
        and (${episodes ?? null}::int[] is null or episode = any(${episodes ?? null}::int[]))
    `,
    sql`
      update public.entries e set status = 'watchlist', watched_at = null
      where e.user_id = ${userId}::uuid and e.movie_id = ${showId} and e.media_type = 'tv'
        and not e.tv_manually_watched and not exists (
          select 1 from public.tv_episodes_watched t where t.user_id = e.user_id and t.show_id = e.movie_id
        )
    `,
  ]);
  await invalidateProfile(userId);
}
