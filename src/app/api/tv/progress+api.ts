import { getUserId, unauthorized } from '@/server/auth';
import { getSql } from '@/server/db';
import { getSeason, getShow } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();
  const limited = await enforceRateLimit(request, {
    name: 'tv-progress-read',
    limit: 120,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;
  return readProgress(userId);
}

async function readProgress(userId: string) {
  const sql = getSql();
  const [shows, episodes] = await Promise.all([
    sql`select movie_id as id, title, poster_path as "posterPath", release_date as "releaseDate"
        from public.entries where user_id = ${userId} and media_type = 'tv' order by updated_at desc`,
    sql`select show_id as "showId", season, episode, watched_at as "watchedAt"
        from public.tv_episodes_watched where user_id = ${userId}`,
  ]);
  return Response.json({ shows, episodes }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();
  const limited = await enforceRateLimit(request, {
    name: 'tv-progress-write',
    limit: 120,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;
  const body = await request.json().catch(() => null);
  const id = body?.id;
  if (!Number.isInteger(id) || id < 1 || id > 2147483647 || typeof body.watched !== 'boolean') {
    return Response.json({ error: 'Invalid progress update' }, { status: 400 });
  }
  const { season, episode, watched } = body;
  const isSeason = season !== undefined;
  const isEpisode = episode !== undefined;
  if ((isSeason && (!Number.isInteger(season) || season < 0 || season > 9999)) ||
      (isEpisode && (!isSeason || !Number.isInteger(episode) || episode < 1 || episode > 9999))) {
    return Response.json({ error: 'Invalid season or episode' }, { status: 400 });
  }

  const today = new Date().toISOString().slice(0, 10);
  const date = body.watchedOn;
  if (date !== undefined && (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      date < '1900-01-01' || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date || date > today)) {
    return Response.json({ error: 'Use a valid watch date no later than today (YYYY-MM-DD).' }, { status: 400 });
  }
  const sql = getSql();
  if (watched) {
    const episodes = isSeason ? await getSeason(id, season) : [];
    const available = episodes.filter((item) =>
      item.airDate && item.airDate <= (date ?? today) && (!isEpisode || item.number === episode)
    );
    if (isSeason && !available.length) {
      return Response.json({ error: 'No matching episodes had aired by that watch date.' }, { status: 400 });
    }
    const show = await getShow(id);
    if (!show) {
      return Response.json(
        { error: 'Could not load this series right now. Try again in a moment.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const episodeNumbers = available.map((item) => item.number);
    const episodeRuntimes = available.map((item) => item.runtime ?? null);
    const watchedAt = date ? `${date}T12:00:00Z` : null;
    await sql`
      with saved as (
        insert into public.entries (
          user_id, movie_id, media_type, title, poster_path, release_date, status, watched_at
        )
        values (
          ${userId}::uuid, ${id}, 'tv', ${show.title}, ${show.posterPath}, ${show.releaseDate},
          'watched', coalesce(${watchedAt}::timestamptz, now())
        )
        on conflict (user_id, movie_id, media_type) do update set
          title = excluded.title,
          poster_path = coalesce(excluded.poster_path, public.entries.poster_path),
          release_date = coalesce(excluded.release_date, public.entries.release_date),
          status = 'watched',
          watched_at = coalesce(public.entries.watched_at, excluded.watched_at),
          updated_at = now()
        returning user_id
      )
      insert into public.tv_episodes_watched (user_id, show_id, season, episode, watched_at, runtime_minutes)
      select user_id, ${id}, ${season ?? 0}, aired.number,
        coalesce(${watchedAt}::timestamptz, now()), aired.runtime
      from saved cross join unnest(${episodeNumbers}::int[], ${episodeRuntimes}::int[]) as aired(number, runtime)
      on conflict do nothing`;
  } else if (isEpisode) {
    await sql.transaction([
      sql`delete from public.tv_episodes_watched where user_id = ${userId}::uuid
          and show_id = ${id} and season = ${season} and episode = ${episode}`,
      sql`update public.entries e set
            status = case when exists (
              select 1 from public.tv_episodes_watched t
              where t.user_id = e.user_id and t.show_id = e.movie_id
            ) then 'watched' else 'watchlist' end,
            updated_at = now()
          where e.user_id = ${userId}::uuid and e.movie_id = ${id} and e.media_type = 'tv'`,
    ]);
  } else if (isSeason) {
    await sql.transaction([
      sql`delete from public.tv_episodes_watched where user_id = ${userId}::uuid
          and show_id = ${id} and season = ${season}`,
      sql`update public.entries e set
            status = case when exists (
              select 1 from public.tv_episodes_watched t
              where t.user_id = e.user_id and t.show_id = e.movie_id
            ) then 'watched' else 'watchlist' end,
            updated_at = now()
          where e.user_id = ${userId}::uuid and e.movie_id = ${id} and e.media_type = 'tv'`,
    ]);
  } else {
    // Removing the show must also remove its episode progress.
    await sql.transaction([
      sql`delete from public.tv_episodes_watched
          where user_id = ${userId}::uuid and show_id = ${id}`,
      sql`delete from public.entries
          where user_id = ${userId}::uuid and movie_id = ${id} and media_type = 'tv'`,
    ]);
  }
  return readProgress(userId);
}
