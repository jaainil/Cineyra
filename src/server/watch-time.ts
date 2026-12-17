import { getSql } from '@/server/db';
import { invalidateProfile } from '@/server/profile-cache';
import { getMovieRuntime, getSeason } from '@/server/tmdb';

type MovieRow = { movie_id: number };
type SeasonRow = { show_id: number; season: number };
type MovieRuntime = { movie_id: number; runtime: number };
type EpisodeRuntime = { show_id: number; season: number; episode: number; runtime: number };

const MAX_MOVIE_BACKFILL = 80;
const MAX_SEASON_BACKFILL = 25;

/**
 * Older rows were stored before runtimes were captured. Fill them in lazily so
 * the collective watch-time stat is accurate without a blocking migration.
 */
async function backfillRuntimes(userId: string) {
  const sql = getSql();
  const [movieRows, seasonRows] = await Promise.all([
    sql`
      select movie_id from public.entries
      where user_id = ${userId}::uuid and media_type = 'movie'
        and status = 'watched' and runtime_minutes is null
      limit ${MAX_MOVIE_BACKFILL}
    `,
    sql`
      select distinct show_id, season from public.tv_episodes_watched
      where user_id = ${userId}::uuid and runtime_minutes is null
      limit ${MAX_SEASON_BACKFILL}
    `,
  ]);

  const movieResults = await Promise.allSettled(
    (movieRows as MovieRow[]).map(async (row) => {
      const runtime = await getMovieRuntime(Number(row.movie_id));
      return runtime ? { movie_id: Number(row.movie_id), runtime } : null;
    })
  );
  const movieUpdates: MovieRuntime[] = movieResults.flatMap((result) =>
    result.status === 'fulfilled' && result.value ? [result.value] : []
  );

  if (movieUpdates.length) {
    await sql`
      update public.entries as e
      set runtime_minutes = v.runtime
      from jsonb_to_recordset(${JSON.stringify(movieUpdates)}::jsonb) as v(movie_id int, runtime int)
      where e.user_id = ${userId}::uuid and e.media_type = 'movie'
        and e.movie_id = v.movie_id and e.runtime_minutes is null
    `;
  }

  const seasonResults = await Promise.allSettled(
    (seasonRows as SeasonRow[]).map(async (row) => {
      const showId = Number(row.show_id);
      const season = Number(row.season);
      const episodes = (await getSeason(showId, season)) ?? [];
      return episodes.flatMap<EpisodeRuntime>((episode) =>
        episode.runtime
          ? [{ show_id: showId, season, episode: episode.number, runtime: episode.runtime }]
          : []
      );
    })
  );
  const episodeUpdates: EpisodeRuntime[] = seasonResults.flatMap((result) =>
    result.status === 'fulfilled' ? result.value : []
  );

  if (episodeUpdates.length) {
    await sql`
      update public.tv_episodes_watched as t
      set runtime_minutes = v.runtime
      from jsonb_to_recordset(${JSON.stringify(episodeUpdates)}::jsonb) as v(show_id int, season int, episode int, runtime int)
      where t.user_id = ${userId}::uuid
        and t.show_id = v.show_id and t.season = v.season and t.episode = v.episode
        and t.runtime_minutes is null
    `;
  }
}

async function readWatchMinutes(userId: string) {
  const sql = getSql();
  const [movieRows, episodeRows] = await Promise.all([
    sql`
      select
        coalesce(sum(runtime_minutes), 0)::int as minutes,
        count(*) filter (where runtime_minutes is null)::int as missing
      from public.entries
      where user_id = ${userId}::uuid and media_type = 'movie' and status = 'watched'
    `,
    sql`
      select
        coalesce(sum(runtime_minutes), 0)::int as minutes,
        count(*) filter (where runtime_minutes is null)::int as missing
      from public.tv_episodes_watched
      where user_id = ${userId}::uuid
    `,
  ]);

  const movies = movieRows[0] as { minutes?: number; missing?: number } | undefined;
  const episodes = episodeRows[0] as { minutes?: number; missing?: number } | undefined;
  return {
    minutes: Number(movies?.minutes ?? 0) + Number(episodes?.minutes ?? 0),
    missing: Number(movies?.missing ?? 0) + Number(episodes?.missing ?? 0),
  };
}

/** Total minutes watched across films, series and episodes. Read-only. */
export async function getWatchMinutes(userId: string): Promise<number> {
  const result = await readWatchMinutes(userId);
  return result.minutes;
}

/**
 * Owner-only repair job. Never call this from a public profile read: it can
 * fetch dozens of TMDB titles. Exposed through POST /api/account/backfill.
 */
export async function backfillWatchTime(userId: string) {
  const before = await readWatchMinutes(userId);
  if (before.missing > 0) {
    await backfillRuntimes(userId);
  }
  const after = await readWatchMinutes(userId);
  if (after.missing !== before.missing) await invalidateProfile(userId);
  return {
    minutes: after.minutes,
    filled: Math.max(0, before.missing - after.missing),
    remaining: after.missing,
  };
}
