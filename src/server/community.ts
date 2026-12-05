import { getSql } from '@/server/db';
import { getPreferences } from '@/server/preferences';
import { getSettings } from '@/server/settings';
import { getMovieRuntime } from '@/server/tmdb';
import { getWatchMinutes } from '@/server/watch-time';
import { readVerdict, VERDICTS, type Verdict } from '@/lib/verdict';
import { readVibes, VIBES, type Vibe } from '@/lib/vibes';
import type {
  AppNotification,
  CommunityStats,
  LibraryEntry,
  PublicProfile,
  Review,
  ReviewAuthor,
} from '@/types/movie';

type Row = Record<string, any>;

const ensuredProfiles = new Map<string, number>();
const PROFILE_CACHE_MS = 5 * 60 * 1000;

function toIso(value: unknown): string {
  if (!value) return new Date(0).toISOString();
  if (value instanceof Date) return value.toISOString();
  return new Date(String(value)).toISOString();
}

export function mapEntry(row: Row): LibraryEntry {
  return {
    id: Number(row.id),
    movieId: Number(row.movie_id),
    mediaType: row.media_type === 'tv' ? 'tv' : 'movie',
    title: row.title,
    posterPath: row.poster_path ?? null,
    releaseDate: row.release_date ?? null,
    status: row.status === 'watched' ? 'watched' : 'watchlist',
    rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
    favorite: !!row.favorite,
    watchedAt: row.watched_at ? toIso(row.watched_at) : null,
    runtime:
      row.runtime_minutes === null || row.runtime_minutes === undefined
        ? null
        : Number(row.runtime_minutes),
    ticket: row.ticket ?? null,
    updatedAt: toIso(row.updated_at),
  };
}

function parseGenreRatings(value: unknown): Record<string, number> {
  if (!value) return {};
  let parsed = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return {};
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};

  const ratings: Record<string, number> = {};
  for (const [key, raw] of Object.entries(parsed as Record<string, unknown>)) {
    const score = Number(raw);
    if (Number.isInteger(score) && score >= 1 && score <= 10) {
      ratings[key] = score;
    }
  }
  return ratings;
}

function mapTagged(value: unknown): ReviewAuthor[] {
  let parsed = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((row) => row && typeof row.username === 'string')
    .map((row) => ({
      id: String(row.id),
      username: row.username,
      displayName: row.displayName ?? row.username,
      avatarUrl: row.avatarUrl ?? null,
    }))
    .slice(0, 20);
}

function mapReview(row: Row, viewerId: string | null): Review {
  return {
    id: Number(row.id),
    movieId: Number(row.movie_id),
    mediaType: row.media_type === 'tv' ? 'tv' : 'movie',
    title: row.title,
    posterPath: row.poster_path ?? null,
    releaseDate: row.release_date ?? null,
    rating: Number(row.rating),
    body: row.body,
    genreRatings: parseGenreRatings(row.genre_ratings),
    vibes: readVibes(row.vibes),
    verdict: readVerdict(row.verdict),
    tagged: mapTagged(row.tagged),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    author: {
      id: row.author_id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url ?? null,
    },
    likeCount: Number(row.like_count ?? 0),
    likedByMe: !!row.liked_by_me,
    isMine: viewerId !== null && row.author_id === viewerId,
  };
}

export async function ensureProfile(userId: string) {
  const sql = getSql();
  const cachedAt = ensuredProfiles.get(userId);
  if (cachedAt && Date.now() - cachedAt < PROFILE_CACHE_MS) {
    const existing = await sql`
      select id, username, display_name, bio, avatar_url, created_at
      from public.profiles where id = ${userId}::uuid limit 1
    `;
    if (existing.length) return existing[0] as Row;
    ensuredProfiles.delete(userId);
  }

  const users = await sql`
    select name, email from neon_auth."user" where id = ${userId}::uuid limit 1
  `;
  const user = users[0] as { name?: string | null; email?: string | null } | undefined;
  if (!user) return null;

  const seed = (user.name || user.email?.split('@')[0] || 'cinephile')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 20) || 'cinephile';
  const displayName = (user.name?.trim() || user.email?.split('@')[0] || 'Cinephile').slice(0, 80);

  // A username collision must never surface as a 500. Retry with a fresh suffix.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const suffix = attempt === 0
      ? userId.replace(/-/g, '').slice(0, 4)
      : Math.random().toString(36).slice(2, 6);
    const username = `${seed.slice(0, 19)}${suffix}`.slice(0, 24);
    try {
      const created = await sql`
        insert into public.profiles (id, username, display_name)
        values (${userId}::uuid, ${username}, ${displayName})
        on conflict (id) do nothing
        returning id, username, display_name, bio, avatar_url, created_at
      `;
      if (created.length) {
        ensuredProfiles.set(userId, Date.now());
        return created[0] as Row;
      }
      break;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '23505') continue;
      throw error;
    }
  }

  const existing = await sql`
    select id, username, display_name, bio, avatar_url, created_at
    from public.profiles where id = ${userId}::uuid limit 1
  `;
  if (existing.length) ensuredProfiles.set(userId, Date.now());
  return (existing[0] as Row | undefined) ?? null;
}

export async function getLibrary(userId: string): Promise<LibraryEntry[]> {
  const sql = getSql();
  const rows = await sql`
    select id, movie_id, media_type, title, poster_path, release_date, status, rating, favorite, watched_at, updated_at, ticket, runtime_minutes
    from public.entries
    where user_id = ${userId}::uuid
    order by updated_at desc
  `;
  return (rows as Row[]).map(mapEntry);
}

export type SaveEntryInput = {
  movieId: number;
  mediaType?: 'movie' | 'tv';
  title: string;
  posterPath?: string | null;
  releaseDate?: string | null;
  status: 'watchlist' | 'watched';
  preserveWatched?: boolean;
  rating?: number | null;
  favorite?: boolean;
  runtime?: number | null;
  ticket?: Record<string, string>;
  screening?: string;
};

export async function saveEntry(userId: string, input: SaveEntryInput): Promise<LibraryEntry> {
  const sql = getSql();
  await ensureProfile(userId);

  const ratingProvided = input.rating !== undefined;
  const favoriteProvided = input.favorite !== undefined;
  const mediaType = input.mediaType === 'tv' ? 'tv' : 'movie';
  const rating = input.rating ?? null;
  const favorite = input.favorite ?? false;
  const runtime =
    mediaType === 'movie'
      ? input.runtime && input.runtime > 0
        ? Math.round(input.runtime)
        : input.status === 'watched'
          ? await getMovieRuntime(input.movieId)
          : null
      : null;

  const rows = await sql`
    insert into public.entries (
      user_id, movie_id, media_type, title, poster_path, release_date, status, rating, favorite, watched_at, updated_at, ticket, runtime_minutes
    )
    values (
      ${userId}::uuid, ${input.movieId}, ${mediaType}, ${input.title}, ${input.posterPath ?? null},
      ${input.releaseDate ?? null}, ${input.status}, ${ratingProvided ? rating : null},
      ${favoriteProvided ? favorite : false}, ${input.status === 'watched' ? input.screening ?? new Date().toISOString() : null}, now(),
      ${input.ticket && input.status === 'watched' ? JSON.stringify(input.ticket) : null}::jsonb,
      ${runtime}
    )
    on conflict (user_id, movie_id, media_type) do update set
      title = excluded.title,
      poster_path = excluded.poster_path,
      release_date = excluded.release_date,
      status = case when ${!!input.preserveWatched} and public.entries.status = 'watched'
        then public.entries.status else excluded.status end,
      rating = case when ${ratingProvided} then excluded.rating else public.entries.rating end,
      favorite = case when ${favoriteProvided} then excluded.favorite else public.entries.favorite end,
      ticket = coalesce(excluded.ticket, public.entries.ticket),
      runtime_minutes = coalesce(public.entries.runtime_minutes, excluded.runtime_minutes),
      watched_at = case
        when excluded.status = 'watched' and ${!!input.screening} then excluded.watched_at
        when excluded.status = 'watched' then coalesce(public.entries.watched_at, now())
        else public.entries.watched_at
      end,
      updated_at = now()
    returning id, movie_id, media_type, title, poster_path, release_date, status, rating, favorite, watched_at, updated_at, ticket, runtime_minutes
  `;

  return mapEntry(rows[0] as Row);
}

export async function deleteEntry(userId: string, movieId: number, mediaType: 'movie' | 'tv' = 'movie') {
  const sql = getSql();
  if (mediaType === 'tv') {
    // Episodes are a separate table; never leave orphaned progress behind.
    await sql.transaction([
      sql`
        delete from public.tv_episodes_watched
        where user_id = ${userId}::uuid and show_id = ${movieId}
      `,
      sql`
        delete from public.entries
        where user_id = ${userId}::uuid and movie_id = ${movieId} and media_type = 'tv'
      `,
    ]);
    return;
  }
  await sql`
    delete from public.entries
    where user_id = ${userId}::uuid and movie_id = ${movieId} and media_type = 'movie'
  `;
}

export async function getMovieReviews(movieId: number, viewerId: string | null, mediaType = 'movie'): Promise<Review[]> {
  const sql = getSql();
  const rows = await sql`
    select r.id, r.movie_id, r.title, r.poster_path, r.release_date, r.rating, r.body,
           r.created_at, r.updated_at, r.genre_ratings, r.media_type, r.vibes, r.verdict,
           p.id as author_id, p.username, p.display_name, p.avatar_url,
           coalesce((
             select json_agg(json_build_object(
               'id', tp.id, 'username', tp.username,
               'displayName', tp.display_name, 'avatarUrl', tp.avatar_url
             ) order by tp.display_name)
             from public.review_tags rt
             join public.profiles tp on tp.id = rt.user_id
             where rt.review_id = r.id and rt.status = 'accepted'
           ), '[]'::json) as tagged,
           (select count(*)::int from public.review_likes l where l.review_id = r.id) as like_count,
           exists(
             select 1 from public.review_likes l
             where l.review_id = r.id and l.user_id = ${viewerId}::uuid
           ) as liked_by_me
    from public.reviews r
    join public.profiles p on p.id = r.user_id
    where r.movie_id = ${movieId} and r.media_type = ${mediaType}
      and r.status = 'published'
      and coalesce((select s.profile_visibility from public.user_settings s where s.user_id = r.user_id), 'public') = 'public'
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = ${viewerId}::uuid and b.blocked_id = r.user_id)
           or (b.blocker_id = r.user_id and b.blocked_id = ${viewerId}::uuid)
      )
    order by r.created_at desc
    limit 50
  `;
  return (rows as Row[]).map((row) => mapReview(row, viewerId));
}

export async function getFeedReviews(viewerId: string | null, limit = 30): Promise<Review[]> {
  const sql = getSql();
  const rows = await sql`
    select r.id, r.movie_id, r.title, r.poster_path, r.release_date, r.rating, r.body,
           r.created_at, r.updated_at, r.genre_ratings, r.media_type, r.vibes, r.verdict,
           p.id as author_id, p.username, p.display_name, p.avatar_url,
           coalesce((
             select json_agg(json_build_object(
               'id', tp.id, 'username', tp.username,
               'displayName', tp.display_name, 'avatarUrl', tp.avatar_url
             ) order by tp.display_name)
             from public.review_tags rt
             join public.profiles tp on tp.id = rt.user_id
             where rt.review_id = r.id and rt.status = 'accepted'
           ), '[]'::json) as tagged,
           (select count(*)::int from public.review_likes l where l.review_id = r.id) as like_count,
           exists(
             select 1 from public.review_likes l
             where l.review_id = r.id and l.user_id = ${viewerId}::uuid
           ) as liked_by_me
    from public.reviews r
    join public.profiles p on p.id = r.user_id
    where r.status = 'published'
      and coalesce((select s.profile_visibility from public.user_settings s where s.user_id = r.user_id), 'public') = 'public'
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = ${viewerId}::uuid and b.blocked_id = r.user_id)
           or (b.blocker_id = r.user_id and b.blocked_id = ${viewerId}::uuid)
      )
    order by r.created_at desc
    limit ${limit}
  `;
  return (rows as Row[]).map((row) => mapReview(row, viewerId));
}

export async function getMyReview(
  movieId: number,
  userId: string,
  mediaType = 'movie'
): Promise<Review | null> {
  const sql = getSql();
  const rows = await sql`
    select r.id, r.movie_id, r.title, r.poster_path, r.release_date, r.rating, r.body,
           r.created_at, r.updated_at, r.genre_ratings, r.media_type, r.vibes, r.verdict,
           p.id as author_id, p.username, p.display_name, p.avatar_url,
           coalesce((
             select json_agg(json_build_object(
               'id', tp.id, 'username', tp.username,
               'displayName', tp.display_name, 'avatarUrl', tp.avatar_url
             ) order by tp.display_name)
             from public.review_tags rt
             join public.profiles tp on tp.id = rt.user_id
             where rt.review_id = r.id and rt.status = 'accepted'
           ), '[]'::json) as tagged,
           (select count(*)::int from public.review_likes l where l.review_id = r.id) as like_count,
           exists(
             select 1 from public.review_likes l
             where l.review_id = r.id and l.user_id = ${userId}::uuid
           ) as liked_by_me
    from public.reviews r
    join public.profiles p on p.id = r.user_id
    where r.movie_id = ${movieId} and r.user_id = ${userId}::uuid and r.media_type = ${mediaType}
    limit 1
  `;
  const row = rows[0] as Row | undefined;
  return row ? mapReview(row, userId) : null;
}

export async function getReviewsByAuthor(
  authorId: string,
  viewerId: string | null,
  limit = 30,
  offset = 0
): Promise<Review[]> {
  const sql = getSql();
  const rows = await sql`
    select r.id, r.movie_id, r.title, r.poster_path, r.release_date, r.rating, r.body,
           r.created_at, r.updated_at, r.genre_ratings, r.media_type, r.vibes, r.verdict,
           p.id as author_id, p.username, p.display_name, p.avatar_url,
           coalesce((
             select json_agg(json_build_object(
               'id', tp.id, 'username', tp.username,
               'displayName', tp.display_name, 'avatarUrl', tp.avatar_url
             ) order by tp.display_name)
             from public.review_tags rt
             join public.profiles tp on tp.id = rt.user_id
             where rt.review_id = r.id and rt.status = 'accepted'
           ), '[]'::json) as tagged,
           (select count(*)::int from public.review_likes l where l.review_id = r.id) as like_count,
           exists(
             select 1 from public.review_likes l
             where l.review_id = r.id and l.user_id = ${viewerId}::uuid
           ) as liked_by_me
    from public.reviews r
    join public.profiles p on p.id = r.user_id
    where r.user_id = ${authorId}::uuid
      and (
        r.user_id = ${viewerId}::uuid
        or (
          r.status = 'published'
          and coalesce((select s.profile_visibility from public.user_settings s where s.user_id = r.user_id), 'public') = 'public'
          and not exists (
            select 1 from public.blocks b
            where (b.blocker_id = ${viewerId}::uuid and b.blocked_id = r.user_id)
               or (b.blocker_id = r.user_id and b.blocked_id = ${viewerId}::uuid)
          )
        )
      )
    order by r.created_at desc, r.id desc
    limit ${limit} offset ${offset}
  `;
  return (rows as Row[]).map((row) => mapReview(row, viewerId));
}

export type SaveReviewInput = {
  movieId: number;
  mediaType?: 'movie' | 'tv';
  title: string;
  posterPath?: string | null;
  releaseDate?: string | null;
  rating: number;
  body: string;
  genreRatings?: Record<string, number>;
  vibes?: Vibe[];
  verdict?: Verdict | null;
  taggedUserIds?: string[];
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function saveReview(userId: string, input: SaveReviewInput): Promise<Review> {
  const sql = getSql();
  await ensureProfile(userId);
  const genreRatings = input.genreRatings ?? {};
  const mediaType = input.mediaType ?? 'movie';
  const syncTags = input.taggedUserIds !== undefined;
  const tagged = [...new Set(input.taggedUserIds ?? [])]
    .filter((id) => UUID_PATTERN.test(id) && id !== userId)
    .slice(0, 10);

  // One statement so the review, tag requests, notifications and the matching
  // library row can never commit independently.
  const rows = await sql`
    with review as (
      insert into public.reviews (
        user_id, movie_id, media_type, title, poster_path, release_date, rating, body,
        genre_ratings, vibes, verdict, updated_at
      )
      values (
        ${userId}::uuid, ${input.movieId}, ${mediaType}, ${input.title}, ${input.posterPath ?? null},
        ${input.releaseDate ?? null}, ${input.rating}, ${input.body},
        ${JSON.stringify(genreRatings)}::jsonb, ${input.vibes ?? []}::text[], ${input.verdict ?? null}, now()
      )
      on conflict (user_id, movie_id, media_type) do update set
        title = excluded.title,
        poster_path = excluded.poster_path,
        release_date = excluded.release_date,
        rating = excluded.rating,
        body = excluded.body,
        genre_ratings = excluded.genre_ratings,
        vibes = case when ${input.vibes !== undefined} then excluded.vibes else public.reviews.vibes end,
        verdict = case when ${input.verdict !== undefined} then excluded.verdict else public.reviews.verdict end,
        updated_at = now()
      returning id
    ),
    allowed as (
      select u.id
      from unnest(${tagged}::uuid[]) as u(id)
      join neon_auth."user" au on au.id = u.id
      left join public.user_settings s on s.user_id = u.id
      where ${syncTags} and coalesce(s.allow_tagging, true)
    ),
    removed as (
      delete from public.review_tags rt
      where rt.review_id = (select id from review)
        and ${syncTags}
        and not (rt.user_id = any(select id from allowed))
    ),
    inserted_tags as (
      insert into public.review_tags (review_id, user_id, status)
      select (select id from review), id, 'pending'
      from allowed
      on conflict (review_id, user_id) do nothing
      returning user_id
    ),
    notified as (
      insert into public.notifications (
        user_id, actor_id, type, review_id, movie_id, media_type, title, body
      )
      select
        user_id, ${userId}::uuid, 'review_tag', (select id from review),
        ${input.movieId}, ${mediaType}, ${input.title},
        ${`${input.title} was added to your review requests. Accept to save it to your watchlist.`}
      from inserted_tags
    ),
    entry_sync as (
      insert into public.entries (
        user_id, movie_id, media_type, title, poster_path, release_date, status, rating,
        watched_at, updated_at
      )
      values (
        ${userId}::uuid, ${input.movieId}, ${mediaType}, ${input.title},
        ${input.posterPath ?? null}, ${input.releaseDate ?? null}, 'watched', ${input.rating},
        now(), now()
      )
      on conflict (user_id, movie_id, media_type) do update set
        title = excluded.title,
        poster_path = coalesce(excluded.poster_path, public.entries.poster_path),
        release_date = coalesce(excluded.release_date, public.entries.release_date),
        status = 'watched',
        rating = excluded.rating,
        watched_at = coalesce(public.entries.watched_at, now()),
        updated_at = now()
    )
    select id from review
  `;

  const reviewId = Number(rows[0]?.id);
  const review = await getMyReview(input.movieId, userId, mediaType);
  if (!review) {
    throw new Error(`Review ${Number.isInteger(reviewId) ? reviewId : ''} could not be read back`);
  }
  return review;
}

/** Accepting a tag adds the title to the viewer's watchlist; declining just dismisses it. */
export async function respondToTag(
  userId: string,
  reviewId: number,
  action: 'accept' | 'decline'
) {
  const sql = getSql();
  const rows = await sql`
    select rt.review_id, r.movie_id, r.media_type, r.title, r.poster_path, r.release_date
    from public.review_tags rt
    join public.reviews r on r.id = rt.review_id
    where rt.review_id = ${reviewId}
      and rt.user_id = ${userId}::uuid
      and rt.status = 'pending'
    limit 1
  `;
  const tag = rows[0] as Row | undefined;
  if (!tag) return null;

  if (action === 'decline') {
    await sql`
      update public.review_tags
      set status = 'declined'
      where review_id = ${reviewId} and user_id = ${userId}::uuid
    `;
    await sql`
      update public.notifications
      set read_at = coalesce(read_at, now())
      where user_id = ${userId}::uuid and review_id = ${reviewId} and type = 'review_tag'
    `;
    return { accepted: false };
  }

  await sql.transaction([
    sql`
      update public.review_tags
      set status = 'accepted'
      where review_id = ${reviewId} and user_id = ${userId}::uuid
    `,
    sql`
      insert into public.entries (
        user_id, movie_id, media_type, title, poster_path, release_date, status
      )
      values (
        ${userId}::uuid, ${tag.movie_id}, ${tag.media_type}, ${tag.title},
        ${tag.poster_path}, ${tag.release_date}, 'watchlist'
      )
      on conflict (user_id, movie_id, media_type) do update set
        title = excluded.title,
        poster_path = coalesce(excluded.poster_path, public.entries.poster_path),
        release_date = coalesce(excluded.release_date, public.entries.release_date),
        updated_at = now()
    `,
    sql`
      update public.notifications
      set read_at = coalesce(read_at, now())
      where user_id = ${userId}::uuid and review_id = ${reviewId} and type = 'review_tag'
    `,
  ]);
  return { accepted: true };
}

export async function getMovieStats(movieId: number, mediaType = 'movie'): Promise<CommunityStats> {
  const sql = getSql();
  const [scores, reviews, vibes, verdicts] = await Promise.all([
    sql`
      with scores as (
        select user_id, rating, updated_at, 0 as priority
        from public.entries
        where movie_id = ${movieId} and media_type = ${mediaType} and rating is not null
        union all
        select user_id, rating, updated_at, 1 as priority
        from public.reviews
        where movie_id = ${movieId} and media_type = ${mediaType} and status = 'published'
      ),
      per_user as (
        select distinct on (user_id) user_id, rating
        from scores
        order by user_id, priority desc, updated_at desc
      )
      select
        count(*)::int as count,
        coalesce(avg(rating), 0)::float as average
      from per_user
    `,
    sql`select count(*)::int as count from public.reviews where movie_id = ${movieId} and media_type = ${mediaType} and status = 'published'`,
    sql`select label, count(*)::int as count
        from public.reviews cross join lateral unnest(vibes) as labels(label)
        where movie_id = ${movieId} and media_type = ${mediaType} and status = 'published'
          and label = any(${VIBES}::text[])
        group by label order by count desc, label`,
    sql`select verdict, count(*)::int as count
        from public.reviews
        where movie_id = ${movieId} and media_type = ${mediaType} and status = 'published'
          and verdict = any(${VERDICTS.map((item) => item.id)}::text[])
        group by verdict`,
  ]);

  const row = scores[0] as Row | undefined;
  const verdictCounts = new Map(
    (verdicts as Row[]).map((item) => [String(item.verdict), Number(item.count)])
  );
  return {
    ratingCount: Number(row?.count ?? 0),
    averageRating: Number(row?.average ?? 0),
    reviewCount: Number((reviews[0] as Row | undefined)?.count ?? 0),
    vibes: vibes.map((row) => ({ label: row.label as Vibe, count: Number(row.count) })),
    verdicts: VERDICTS.map((item) => ({
      verdict: item.id,
      count: verdictCounts.get(item.id) ?? 0,
    })),
  };
}

export async function deleteReview(userId: string, reviewId: number) {
  const sql = getSql();
  const rows = await sql`
    delete from public.reviews
    where id = ${reviewId} and user_id = ${userId}::uuid
    returning id
  `;
  return rows.length > 0;
}

export async function toggleReviewLike(userId: string, reviewId: number) {
  const sql = getSql();
  const rows = await sql`
    with deleted as (
      delete from public.review_likes
      where review_id = ${reviewId} and user_id = ${userId}::uuid
      returning 1
    ),
    inserted as (
      insert into public.review_likes (review_id, user_id)
      select ${reviewId}, ${userId}::uuid
      where not exists (select 1 from deleted)
      on conflict do nothing
      returning 1
    )
    select
      (select count(*) from deleted) = 0 as liked,
      (select count(*)::int from public.review_likes where review_id = ${reviewId}) as like_count
  `;
  const row = rows[0] as { liked?: boolean; like_count?: number } | undefined;
  return {
    liked: !!row?.liked,
    likeCount: Number(row?.like_count ?? 0),
  };
}

async function getProfileRow(
  where: 'id' | 'username',
  value: string
): Promise<Row | null> {
  const sql = getSql();
  const rows =
    where === 'id'
      ? await sql`
          select id, username, display_name, bio, avatar_url, created_at
          from public.profiles where id = ${value}::uuid limit 1
        `
      : await sql`
          select id, username, display_name, bio, avatar_url, created_at
          from public.profiles where lower(username) = lower(${value}) limit 1
        `;
  return (rows[0] as Row | undefined) ?? null;
}

async function buildProfile(
  profile: Row,
  viewerId: string | null
): Promise<PublicProfile> {
  const sql = getSql();
  const id = profile.id as string;

  const [statsRows, reviewCountRows, favoritesRows, settings, taste, reviews] = await Promise.all([
    sql`
      select
        count(*) filter (where status = 'watched')::int as watched,
        count(*) filter (where status = 'watchlist')::int as watchlist,
        count(*) filter (where favorite)::int as favorites
      from public.entries
      where user_id = ${id}::uuid
    `,
    sql`select count(*)::int as count from public.reviews where user_id = ${id}::uuid and status = 'published'`,
    sql`
      select id, movie_id, media_type, title, poster_path, release_date, status, rating, favorite, watched_at, updated_at, runtime_minutes
      from public.entries
      where user_id = ${id}::uuid and favorite = true
      order by updated_at desc
      limit 12
    `,
    getSettings(id),
    getPreferences(id),
    getReviewsByAuthor(id, viewerId, 12),
  ]);

  // Only the owner sees their watch time when the profile hides it. This read
  // never triggers TMDB backfill; that is an owner-only background job.
  const watchMinutes =
    settings.showWatchTime || viewerId === id ? await getWatchMinutes(id) : 0;

  const stats = (statsRows[0] as Row | undefined) ?? {};

  return {
    id,
    username: profile.username,
    displayName: profile.display_name,
    bio: profile.bio ?? null,
    avatarUrl: profile.avatar_url ?? null,
    createdAt: toIso(profile.created_at),
    stats: {
      watched: Number(stats.watched ?? 0),
      watchlist: Number(stats.watchlist ?? 0),
      reviews: Number((reviewCountRows[0] as Row | undefined)?.count ?? 0),
      favorites: Number(stats.favorites ?? 0),
      watchMinutes,
    },
    reviews,
    favorites: (favoritesRows as Row[]).map(mapEntry),
    taste,
  };
}

export async function getMyProfile(
  userId: string,
  viewerId: string | null
): Promise<PublicProfile | null> {
  const profile = await getProfileRow('id', userId) ?? await ensureProfile(userId);
  return profile ? buildProfile(profile, viewerId) : null;
}

export async function getProfileByUsername(
  username: string,
  viewerId: string | null
): Promise<PublicProfile | null> {
  const profile = await getProfileRow('username', username);
  if (!profile) return null;
  if (viewerId !== profile.id) {
    const settings = await getSettings(profile.id);
    if (settings.profileVisibility === 'private') return null;
    if (viewerId) {
      const blocked = await getSql()`
        select 1 from public.blocks
        where (blocker_id = ${viewerId}::uuid and blocked_id = ${profile.id}::uuid)
           or (blocker_id = ${profile.id}::uuid and blocked_id = ${viewerId}::uuid)
        limit 1
      `;
      if (blocked.length) return null;
    }
  }
  return buildProfile(profile, viewerId);
}

export async function searchProfiles(
  query: string,
  excludeId: string | null,
  limit = 8
): Promise<ReviewAuthor[]> {
  const trimmed = query.trim().slice(0, 60);
  if (trimmed.length < 2) return [];

  const sql = getSql();
  const pattern = `%${trimmed}%`;
  const rows = await sql`
    select id, username, display_name, avatar_url
    from public.profiles
    where (username ilike ${pattern} or display_name ilike ${pattern})
      and (${excludeId}::uuid is null or id <> ${excludeId}::uuid)
      and coalesce((select s.profile_visibility from public.user_settings s where s.user_id = public.profiles.id), 'public') = 'public'
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = ${excludeId}::uuid and b.blocked_id = public.profiles.id)
           or (b.blocker_id = public.profiles.id and b.blocked_id = ${excludeId}::uuid)
      )
    order by (lower(username) = lower(${trimmed})) desc, display_name
    limit ${Math.min(Math.max(limit, 1), 20)}
  `;

  return (rows as Row[]).map((row) => ({
    id: String(row.id),
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url ?? null,
  }));
}

function mapNotification(row: Row): AppNotification {
  return {
    id: Number(row.id),
    type: row.type,
    movieId: row.movie_id === null || row.movie_id === undefined ? null : Number(row.movie_id),
    reviewId: row.review_id === null || row.review_id === undefined ? null : Number(row.review_id),
    mediaType: row.media_type === 'tv' ? 'tv' : 'movie',
    title: row.title ?? null,
    body: row.body ?? null,
    read: row.read_at !== null && row.read_at !== undefined,
    tagStatus: row.tag_status === 'pending' || row.tag_status === 'accepted' || row.tag_status === 'declined'
      ? row.tag_status
      : null,
    createdAt: toIso(row.created_at),
    actor: row.actor_id
      ? {
          id: String(row.actor_id),
          username: row.actor_username ?? 'cinephile',
          displayName: row.actor_display_name ?? row.actor_username ?? 'Cinephile',
          avatarUrl: row.actor_avatar_url ?? null,
        }
      : null,
  };
}

export async function getNotifications(userId: string, limit = 40): Promise<AppNotification[]> {
  const sql = getSql();
  const rows = await sql`
    select n.id, n.type, n.movie_id, n.review_id, n.media_type, n.title, n.body, n.read_at, n.created_at,
           p.id as actor_id, p.username as actor_username,
           p.display_name as actor_display_name, p.avatar_url as actor_avatar_url,
           rt.status as tag_status
    from public.notifications n
    left join public.profiles p on p.id = n.actor_id
    left join public.review_tags rt on rt.review_id = n.review_id and rt.user_id = n.user_id
    where n.user_id = ${userId}::uuid
      and (
        n.actor_id is null
        or not exists (
          select 1 from public.blocks b
          where (b.blocker_id = ${userId}::uuid and b.blocked_id = n.actor_id)
             or (b.blocker_id = n.actor_id and b.blocked_id = ${userId}::uuid)
        )
      )
      and (
        n.review_id is null
        or exists (select 1 from public.reviews r where r.id = n.review_id and r.status <> 'removed')
      )
    order by n.created_at desc
    limit ${Math.min(Math.max(limit, 1), 100)}
  `;
  return (rows as Row[]).map(mapNotification);
}

export async function getUnreadNotificationCount(userId: string): Promise<number> {
  const sql = getSql();
  const rows = await sql`
    select count(*)::int as count
    from public.notifications n
    where n.user_id = ${userId}::uuid and n.read_at is null
      and (
        n.actor_id is null
        or not exists (
          select 1 from public.blocks b
          where (b.blocker_id = ${userId}::uuid and b.blocked_id = n.actor_id)
             or (b.blocker_id = n.actor_id and b.blocked_id = ${userId}::uuid)
        )
      )
      and (
        n.review_id is null
        or exists (select 1 from public.reviews r where r.id = n.review_id and r.status <> 'removed')
      )
  `;
  return Number((rows[0] as Row | undefined)?.count ?? 0);
}

export async function markNotificationsRead(userId: string): Promise<void> {
  const sql = getSql();
  await sql`
    update public.notifications
    set read_at = now()
    where user_id = ${userId}::uuid and read_at is null
  `;
}
