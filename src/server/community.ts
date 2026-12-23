import { cachedJson } from '@/lib/redis';
import { getSql, lockWrite } from '@/server/db';
import { invalidateProfile, PROFILE_CACHE_STALE_SECONDS, PROFILE_CACHE_TTL_SECONDS, profileRevision } from '@/server/profile-cache';
import { getPreferences } from '@/server/preferences';
import { getSettings } from '@/server/settings';

import { deleteTvEntry, lockTvEntry } from '@/server/tv-progress';
import { getWatchMinutes } from '@/server/watch-time';
import { isUnreleased } from '@/server/validation';
import { readVerdict, VERDICTS, type Verdict } from '@/lib/verdict';
import { readVibes, VIBES, type Vibe } from '@/lib/vibes';
import type {
  AppNotification,
  CommunityStats,
  LibraryEntry,
  OwnProfile,
  PublicFavorite,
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
  // Older clients could mark a title watched before it came out. Never show
  // that as watched: it also hid the control that would undo it.
  const unreleased = isUnreleased(row.release_date);
  return {
    id: Number(row.id),
    movieId: Number(row.movie_id),
    mediaType: row.media_type === 'tv' ? 'tv' : 'movie',
    title: row.title,
    posterPath: row.poster_path ?? null,
    releaseDate: row.release_date ?? null,
    status: row.status === 'watched' && !unreleased ? 'watched' : 'watchlist',
    ...(row.media_type === 'tv' && typeof row.tv_manually_watched === 'boolean'
      ? { tvManuallyWatched: row.tv_manually_watched && !unreleased }
      : {}),
    rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
    favorite: !!row.favorite,
    watchedAt: row.watched_at && !unreleased ? toIso(row.watched_at) : null,
    runtime:
      row.runtime_minutes === null || row.runtime_minutes === undefined
        ? null
        : Number(row.runtime_minutes),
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
    watchedAt:
      viewerId !== null && String(row.author_id) === viewerId && row.watched_at
        ? toIso(row.watched_at)
        : null,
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
      : globalThis.crypto.randomUUID().slice(0, 5);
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

export async function getLibrary(
  userId: string,
  limit = 10_000,
  offset = 0,
): Promise<LibraryEntry[]> {
  const sql = getSql();
  const boundedLimit = Math.min(Math.max(Math.floor(limit) || 0, 0), 10_000);
  const boundedOffset = Math.max(Math.floor(offset) || 0, 0);
  const rows = await sql`
    select id, movie_id, media_type, title, poster_path, release_date, status, rating, favorite, watched_at, updated_at, runtime_minutes, tv_manually_watched
    from public.entries
    where user_id = ${userId}::uuid
    order by updated_at desc, id desc
    limit ${boundedLimit} offset ${boundedOffset}
  `;
  return (rows as Row[]).map(mapEntry);
}

const LIBRARY_CURSOR_PATTERN = /^(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\|(\d+)$/;

function encodeLibraryCursor(updatedAt: Date, id: number) {
  return Buffer.from(`${updatedAt.toISOString()}|${id}`, 'utf8').toString('base64url');
}

export function decodeLibraryCursor(cursor: string | null | undefined) {
  if (!cursor) return null;
  if (!/^[A-Za-z0-9_-]{4,200}$/.test(cursor)) return undefined;
  try {
    const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
    const match = LIBRARY_CURSOR_PATTERN.exec(decoded);
    if (!match) return undefined;
    const updatedAt = new Date(match[1]);
    const id = Number(match[2]);
    if (Number.isNaN(updatedAt.getTime()) || !Number.isSafeInteger(id) || id < 1) return undefined;
    return { updatedAt: updatedAt.toISOString(), id };
  } catch {
    return undefined;
  }
}

/** A viewer-scoped fingerprint of the full entry snapshot, including deletions.
 * Compute only on opt-in first-page requests, never on subsequent pages. */
export async function getLibraryRevision(userId: string): Promise<string> {
  const sql = getSql();
  const rows = await sql`
    select md5(coalesce(string_agg(to_jsonb(e)::text, E'\\n' order by e.id), '')) as revision
    from public.entries e
    where e.user_id = ${userId}::uuid
  `;
  return String(rows[0].revision);
}

/** Cursor-paginated library read for large accounts (newest updated first). */
export async function getLibraryPage(
  userId: string,
  options: { limit?: number; cursor?: string | null } = {},
): Promise<{ entries: LibraryEntry[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(Math.floor(options.limit ?? 100) || 0, 1), 200);
  const decoded = decodeLibraryCursor(options.cursor);
  if (decoded === undefined) throw new Error('Invalid library cursor');
  const sql = getSql();
  const rows = await sql`
    select id, movie_id, media_type, title, poster_path, release_date, status, rating, favorite, watched_at, updated_at, runtime_minutes, tv_manually_watched
    from public.entries
    where user_id = ${userId}::uuid
      and (${decoded?.updatedAt ?? null}::timestamptz is null
        or (updated_at, id) < (${decoded?.updatedAt ?? null}::timestamptz, ${decoded?.id ?? 0}::bigint))
    order by updated_at desc, id desc
    limit ${limit + 1}
  `;
  const mapped = (rows as Row[]).map(mapEntry);
  const hasMore = mapped.length > limit;
  const entries = hasMore ? mapped.slice(0, limit) : mapped;
  const last = rows[Math.min(limit, rows.length) - 1] as Row | undefined;
  const nextCursor = hasMore && last
    ? encodeLibraryCursor(new Date(String(last.updated_at)), Number(last.id))
    : null;
  return { entries, nextCursor };
}

export type SaveEntryInput = {
  movieId: number;
  mediaType?: 'movie' | 'tv';
  title: string;
  posterPath?: string | null;
  releaseDate?: string | null;
  status: 'watchlist' | 'watched';
  preserveWatched?: boolean;
  tvManuallyWatched?: boolean;
  rating?: number | null;
  favorite?: boolean;
  runtime?: number | null;
};

export async function saveEntry(userId: string, input: SaveEntryInput): Promise<LibraryEntry> {
  const sql = getSql();
  await ensureProfile(userId);

  const ratingProvided = input.rating !== undefined;
  const favoriteProvided = input.favorite !== undefined;
  const mediaType = input.mediaType === 'tv' ? 'tv' : 'movie';
  const rating = input.rating ?? null;
  const favorite = input.favorite ?? false;
  // Runtime is resolved server-side by the library route before this call;
  // never trust a client-supplied number, and do not trigger a second TMDB
  // lookup per save here.
  const runtime =
    mediaType === 'movie' && input.runtime && input.runtime > 0
      ? Math.round(input.runtime)
      : null;

  const tvManuallyWatched = mediaType === 'tv' && (input.tvManuallyWatched ?? input.status === 'watched');
  const tvStatus = tvManuallyWatched ? 'watched' : 'watchlist';
  const status = mediaType === 'tv' ? tvStatus : input.status;
  // Favouriting and clearing a rating may echo the client's old effective status.
  const keepTvManualStatus = input.tvManuallyWatched === undefined
    && (input.rating === null || (!ratingProvided && favoriteProvided));
  const query = sql`
    insert into public.entries (
      user_id, movie_id, media_type, title, poster_path, release_date, status, rating, favorite, watched_at, updated_at, runtime_minutes, tv_manually_watched
    )
    values (
      ${userId}::uuid, ${input.movieId}, ${mediaType}, ${input.title}, ${input.posterPath ?? null},
      ${input.releaseDate ?? null}, ${status}, ${ratingProvided ? rating : null},
      ${favoriteProvided ? favorite : false},
      ${status === 'watched' ? new Date().toISOString() : null}, now(),
      ${runtime}, ${tvManuallyWatched}
    )
    on conflict (user_id, movie_id, media_type) do update set
      title = excluded.title,
      poster_path = coalesce(excluded.poster_path, public.entries.poster_path),
      release_date = coalesce(excluded.release_date, public.entries.release_date),
      status = case
        when excluded.media_type = 'tv' and ${keepTvManualStatus} then entries.status
        when ${!!input.preserveWatched} and public.entries.status = 'watched'
        then public.entries.status
        when excluded.status = 'watchlist' and excluded.media_type = 'tv' and exists (
          select 1 from public.tv_episodes_watched t
          where t.user_id = entries.user_id and t.show_id = entries.movie_id
        ) then 'watched' else excluded.status end,
      tv_manually_watched = case when ${keepTvManualStatus} then entries.tv_manually_watched
        else excluded.tv_manually_watched or (${!!input.preserveWatched} and entries.tv_manually_watched) end,
      rating = case when ${ratingProvided} then excluded.rating else public.entries.rating end,
      favorite = case when ${favoriteProvided} then excluded.favorite else public.entries.favorite end,
      runtime_minutes = coalesce(public.entries.runtime_minutes, excluded.runtime_minutes),
      watched_at = case
        when excluded.media_type = 'tv' and ${keepTvManualStatus} then entries.watched_at
        when excluded.status = 'watched' then coalesce(public.entries.watched_at, now())
        when excluded.media_type = 'tv' and not (${!!input.preserveWatched} and entries.tv_manually_watched)
          and not exists (
            select 1 from public.tv_episodes_watched t
            where t.user_id = entries.user_id and t.show_id = entries.movie_id
          ) then null
        else public.entries.watched_at
      end,
      updated_at = now()
    returning id, movie_id, media_type, title, poster_path, release_date, status, rating, favorite, watched_at, updated_at, runtime_minutes, tv_manually_watched
  `;
  const rows = mediaType === 'tv'
    ? (await sql.transaction([lockTvEntry(sql, userId, input.movieId), query]))[1]
    : await query;
  await invalidateProfile(userId);
  return mapEntry(rows[0] as Row);
}

export async function deleteEntry(userId: string, movieId: number, mediaType: 'movie' | 'tv' = 'movie') {
  if (mediaType === 'tv') return deleteTvEntry(userId, movieId, true);
  const sql = getSql();
  await sql.transaction([
    sql`delete from public.entries
      where user_id = ${userId}::uuid and movie_id = ${movieId} and media_type = 'movie'`,
    sql`delete from public.release_reminders
      where user_id = ${userId}::uuid and movie_id = ${movieId} and media_type = 'movie'`,
  ]);
  await invalidateProfile(userId);
}

export async function getMovieReviews(movieId: number, viewerId: string | null, mediaType = 'movie'): Promise<Review[]> {
  const sql = getSql();
  const rows = await sql`
    select r.id, r.movie_id, r.title, r.poster_path, r.release_date, r.rating, r.body,
           r.created_at, r.updated_at, r.genre_ratings, r.media_type, r.vibes, r.verdict,
           e.watched_at,
           p.id as author_id, p.username, p.display_name, p.avatar_url,
           coalesce((
             select json_agg(json_build_object(
               'id', tp.id, 'username', tp.username,
               'displayName', tp.display_name, 'avatarUrl', tp.avatar_url
             ) order by tp.display_name)
             from public.review_tags rt
             join public.profiles tp on tp.id = rt.user_id
              where rt.review_id = r.id and rt.status = 'accepted'
                and public.can_view_community_profile(tp.id, ${viewerId}::uuid)
           ), '[]'::json) as tagged,
           (select count(*)::int from public.review_likes l where l.review_id = r.id) as like_count,
           exists(
             select 1 from public.review_likes l
             where l.review_id = r.id and l.user_id = ${viewerId}::uuid
           ) as liked_by_me
    from public.reviews r
    join public.profiles p on p.id = r.user_id
    left join public.entries e
      on e.user_id = r.user_id and e.movie_id = r.movie_id and e.media_type = r.media_type
    where r.movie_id = ${movieId} and r.media_type = ${mediaType}
      and public.can_view_community_review(r.user_id, ${viewerId}::uuid, r.status)
    -- The owner must still be able to edit a review older than the public page.
    order by case when r.user_id = ${viewerId}::uuid then 0 else 1 end, r.created_at desc, r.id desc
    limit 50
  `;
  return (rows as Row[]).map((row) => mapReview(row, viewerId));
}

export async function getFeedReviews(viewerId: string | null, limit = 30, offset = 0): Promise<Review[]> {
  const sql = getSql();
  const rows = await sql`
    select r.id, r.movie_id, r.title, r.poster_path, r.release_date, r.rating, r.body,
           r.created_at, r.updated_at, r.genre_ratings, r.media_type, r.vibes, r.verdict,
           e.watched_at,
           p.id as author_id, p.username, p.display_name, p.avatar_url,
           coalesce((
             select json_agg(json_build_object(
               'id', tp.id, 'username', tp.username,
               'displayName', tp.display_name, 'avatarUrl', tp.avatar_url
             ) order by tp.display_name)
             from public.review_tags rt
             join public.profiles tp on tp.id = rt.user_id
              where rt.review_id = r.id and rt.status = 'accepted'
                and public.can_view_community_profile(tp.id, ${viewerId}::uuid)
           ), '[]'::json) as tagged,
           (select count(*)::int from public.review_likes l where l.review_id = r.id) as like_count,
           exists(
             select 1 from public.review_likes l
             where l.review_id = r.id and l.user_id = ${viewerId}::uuid
           ) as liked_by_me
    from public.reviews r
    join public.profiles p on p.id = r.user_id
    left join public.entries e
      on e.user_id = r.user_id and e.movie_id = r.movie_id and e.media_type = r.media_type
    where public.can_view_community_review(r.user_id, ${viewerId}::uuid, r.status)
    order by r.created_at desc, r.id desc
    limit ${limit} offset ${offset}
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
           e.watched_at,
           p.id as author_id, p.username, p.display_name, p.avatar_url,
           coalesce((
             select json_agg(json_build_object(
               'id', tp.id, 'username', tp.username,
               'displayName', tp.display_name, 'avatarUrl', tp.avatar_url
             ) order by tp.display_name)
             from public.review_tags rt
             join public.profiles tp on tp.id = rt.user_id
              where rt.review_id = r.id and rt.status in ('accepted', 'pending')
           ), '[]'::json) as tagged,
           (select count(*)::int from public.review_likes l where l.review_id = r.id) as like_count,
           exists(
             select 1 from public.review_likes l
             where l.review_id = r.id and l.user_id = ${userId}::uuid
           ) as liked_by_me
    from public.reviews r
    join public.profiles p on p.id = r.user_id
    left join public.entries e
      on e.user_id = r.user_id and e.movie_id = r.movie_id and e.media_type = r.media_type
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
           e.watched_at,
           p.id as author_id, p.username, p.display_name, p.avatar_url,
           coalesce((
             select json_agg(json_build_object(
               'id', tp.id, 'username', tp.username,
               'displayName', tp.display_name, 'avatarUrl', tp.avatar_url
             ) order by tp.display_name)
             from public.review_tags rt
             join public.profiles tp on tp.id = rt.user_id
              where rt.review_id = r.id and rt.status = 'accepted'
                and public.can_view_community_profile(tp.id, ${viewerId}::uuid)
           ), '[]'::json) as tagged,
           (select count(*)::int from public.review_likes l where l.review_id = r.id) as like_count,
           exists(
             select 1 from public.review_likes l
             where l.review_id = r.id and l.user_id = ${viewerId}::uuid
           ) as liked_by_me
    from public.reviews r
    join public.profiles p on p.id = r.user_id
    left join public.entries e
      on e.user_id = r.user_id and e.movie_id = r.movie_id and e.media_type = r.media_type
    where r.user_id = ${authorId}::uuid
      and (
        r.user_id = ${viewerId}::uuid
        or public.can_view_community_review(r.user_id, ${viewerId}::uuid, r.status)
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
  /** ISO timestamp for the entry's watched_at; omitted preserves the existing date. */
  watchedAt?: string | null;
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
  const watchedAtProvided = input.watchedAt !== undefined && input.watchedAt !== null;
  const watchedAt = watchedAtProvided ? input.watchedAt : null;
  const syncTags = input.taggedUserIds !== undefined;
  const tagged = [...new Set((input.taggedUserIds ?? []).map((id) => id.toLowerCase()))]
    .filter((id) => UUID_PATTERN.test(id) && id !== userId)
    .slice(0, 10);

  // One statement so the review, tag requests, notifications and the matching
  // library row can never commit independently.
  const query = sql`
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
        poster_path = coalesce(excluded.poster_path, public.reviews.poster_path),
        release_date = coalesce(excluded.release_date, public.reviews.release_date),
        rating = excluded.rating,
        body = excluded.body,
        genre_ratings = excluded.genre_ratings,
        vibes = case when ${input.vibes !== undefined} then excluded.vibes else public.reviews.vibes end,
        verdict = case when ${input.verdict !== undefined} then excluded.verdict else public.reviews.verdict end,
        updated_at = now()
      returning id, status
    ),
    allowed as (
      select u.id
      from unnest(${tagged}::uuid[]) as u(id)
      join public.profiles p on p.id = u.id
      left join public.user_settings s on s.user_id = u.id
      cross join review r
      where ${syncTags} and coalesce(s.allow_tagging, true)
        and public.can_view_community_review(${userId}::uuid, u.id, r.status)
    ),
    removed as (
      delete from public.review_tags rt
      where rt.review_id = (select id from review)
        and ${syncTags}
        and rt.status <> 'declined'
        and not (rt.user_id = any(${tagged}::uuid[]))
      returning rt.user_id, rt.review_id
    ),
    cleared_notifications as (
      delete from public.notifications n using removed
      where n.user_id = removed.user_id and n.review_id = removed.review_id and n.type = 'review_tag'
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
        watched_at, updated_at, tv_manually_watched
      )
      values (
        ${userId}::uuid, ${input.movieId}, ${mediaType}, ${input.title},
        ${input.posterPath ?? null}, ${input.releaseDate ?? null}, 'watched', ${input.rating},
        ${watchedAt ?? new Date().toISOString()}, now(), ${mediaType === 'tv'}
      )
      on conflict (user_id, movie_id, media_type) do update set
        title = excluded.title,
        poster_path = coalesce(excluded.poster_path, public.entries.poster_path),
        release_date = coalesce(excluded.release_date, public.entries.release_date),
        status = 'watched',
        tv_manually_watched = excluded.tv_manually_watched,
        rating = excluded.rating,
        watched_at = case
          when ${watchedAtProvided} then excluded.watched_at
          else coalesce(public.entries.watched_at, now())
        end,
        updated_at = now()
    )
    select id from review
  `;
  const rows = mediaType === 'tv'
    ? (await sql.transaction([lockTvEntry(sql, userId, input.movieId), query]))[1]
    : await query;

  const reviewId = Number(rows[0]?.id);
  const review = await getMyReview(input.movieId, userId, mediaType);
  if (!review) {
    throw new Error(`Review ${Number.isInteger(reviewId) ? reviewId : ''} could not be read back`);
  }
  await invalidateProfile(userId);
  return review;
}

/** Accepting a tag adds the title to the viewer's watchlist; declining just dismisses it. */
export async function respondToTag(
  userId: string,
  reviewId: number,
  action: 'accept' | 'decline'
) {
  const sql = getSql();
  const status = action === 'accept' ? 'accepted' : 'declined';
  const [, rows] = await sql.transaction([
    lockWrite(sql, `review:${reviewId}`),
    sql`
      with resolved as (
        update public.review_tags rt
        set status = ${status}
        from public.reviews r
        where rt.review_id = ${reviewId} and rt.user_id = ${userId}::uuid
          and rt.status = 'pending' and r.id = rt.review_id
          and public.can_view_community_review(r.user_id, rt.user_id, r.status)
          and (${action} = 'decline' or coalesce((
            select allow_tagging from public.user_settings where user_id = rt.user_id
          ), true))
        returning rt.user_id, rt.review_id, r.movie_id, r.media_type, r.title, r.poster_path, r.release_date
      ), saved as (
        insert into public.entries (user_id, movie_id, media_type, title, poster_path, release_date, status)
        select user_id, movie_id, media_type, title, poster_path, release_date, 'watchlist'
        from resolved where ${action} = 'accept'
        on conflict (user_id, movie_id, media_type) do nothing
      ), notified as (
        update public.notifications n
        set read_at = coalesce(n.read_at, now())
        from resolved
        where n.user_id = resolved.user_id and n.review_id = resolved.review_id and n.type = 'review_tag'
      )
      select 1 from resolved
      union all
      select 1 from public.review_tags rt
      join public.reviews r on r.id = rt.review_id
      where rt.review_id = ${reviewId} and rt.user_id = ${userId}::uuid and rt.status = ${status}
        and public.can_view_community_review(r.user_id, rt.user_id, r.status)
    `,
  ]);
  if (rows.length) await invalidateProfile(userId);
  return rows.length ? { accepted: action === 'accept' } : null;
}

export async function getMovieStats(movieId: number, mediaType = 'movie'): Promise<CommunityStats> {
  const sql = getSql();
  // Library ratings and saves are private. Public charts use only published public reviews.
  const [row] = await sql`
    with visible as (
      select rating, vibes, verdict from public.reviews
      where movie_id = ${movieId} and media_type = ${mediaType}
        and public.can_view_community_review(user_id, null::uuid, status)
    ), vibe_counts as (
      select label, count(*)::int as count
      from visible cross join lateral unnest(vibes) as labels(label)
      where label = any(${VIBES}::text[]) group by label
    ), verdict_counts as (
      select verdict, count(*)::int as count from visible where verdict is not null group by verdict
    ), rating_counts as (
      select rating, count(*)::int as count from visible group by rating
    )
    select count(*)::int as count, coalesce(avg(rating), 0)::float as average,
      coalesce((select json_agg(v order by v.count desc, v.label) from vibe_counts v), '[]') as vibes,
      coalesce((select json_object_agg(verdict, count) from verdict_counts), '{}') as verdicts,
      coalesce((select json_object_agg(rating, count) from rating_counts), '{}') as ratings
    from visible
  `;
  const ratings = (row?.ratings ?? {}) as Record<string, number>;
  return {
    ratingCount: Number(row?.count ?? 0),
    averageRating: Number(row?.average ?? 0),
    reviewCount: Number(row?.count ?? 0),
    ratingDistribution: Array.from({ length: 10 }, (_, index) =>
      Number(ratings[String(index + 1)] ?? 0)
    ),
    vibes: row?.vibes ?? [],
    verdicts: VERDICTS.map((item) => ({
      verdict: item.id,
      count: Number(row?.verdicts?.[item.id] ?? 0),
    })),
  };
}

/**
 * Hidden and removed reviews stay in place: deleting one would cascade its
 * reports away and let the author repost it as a clean, published review.
 */
export async function deleteReview(
  userId: string,
  reviewId: number
): Promise<'deleted' | 'moderated' | 'missing'> {
  const sql = getSql();
  // Same lock as reporting, so a review cannot be auto-hidden mid-delete.
  const [, rows] = await sql.transaction([
    lockWrite(sql, `review:${reviewId}`),
    sql`
      with target as (
        select id from public.reviews where id = ${reviewId} and user_id = ${userId}::uuid
      ), deleted as (
        delete from public.reviews r using target t
        where r.id = t.id and r.status = 'published'
        returning r.id
      )
      select exists(select 1 from deleted) as deleted from target
    `,
  ]);
  if (!rows[0]) return 'missing';
  if (rows[0].deleted !== true) return 'moderated';
  await invalidateProfile(userId);
  return 'deleted';
}

export async function setReviewLike(userId: string, reviewId: number, liked?: boolean) {
  const sql = getSql();
  const [, rows] = await sql.transaction([
    lockWrite(sql, `review:${reviewId}`),
    sql`
      with desired as (
        select r.id, coalesce(${liked ?? null}::boolean, not exists (
          select 1 from public.review_likes where review_id = r.id and user_id = ${userId}::uuid
        )) as liked
        from public.reviews r where r.id = ${reviewId}
          and public.can_view_community_review(r.user_id, ${userId}::uuid, r.status)
      ), deleted as (
        delete from public.review_likes l using desired d
        where l.review_id = d.id and l.user_id = ${userId}::uuid and not d.liked returning 1
      ), inserted as (
        insert into public.review_likes (review_id, user_id)
        select id, ${userId}::uuid from desired where liked on conflict do nothing returning 1
      )
      select liked, (
        (select count(*) from public.review_likes where review_id = desired.id)
        + (select count(*) from inserted) - (select count(*) from deleted)
      )::int as like_count from desired
    `,
  ]);
  if (rows[0]) await invalidateProfile(userId);
  return rows[0] ? { liked: rows[0].liked === true, likeCount: Number(rows[0].like_count) } : null;
}

type OwnProfileBase = Omit<OwnProfile, 'reviews'>;
type PublicProfileBase = Omit<PublicProfile, 'reviews'>;

function toPublicFavorite(entry: LibraryEntry): PublicFavorite {
  return {
    movieId: entry.movieId,
    mediaType: entry.mediaType,
    title: entry.title,
    posterPath: entry.posterPath,
    releaseDate: entry.releaseDate,
  };
}

/** Lists each public field explicitly, so new private fields stay private. */
function toPublicProfileBase(base: OwnProfileBase): PublicProfileBase {
  return {
    id: base.id,
    username: base.username,
    displayName: base.displayName,
    bio: base.bio,
    avatarUrl: base.avatarUrl,
    createdAt: base.createdAt,
    stats: {
      watched: base.stats.watched,
      reviews: base.stats.reviews,
      favorites: base.stats.favorites,
      watchMinutes: base.stats.watchMinutes,
    },
    favorites: base.favorites.map(toPublicFavorite),
    taste: base.taste && {
      industries: base.taste.industries,
      genres: base.taste.genres,
      directors: base.taste.directors,
    },
    showWatchTime: base.showWatchTime,
  };
}

async function loadProfileBase(
  profile: Row,
  options: { owner: boolean }
): Promise<OwnProfileBase> {
  const sql = getSql();
  const id = profile.id as string;

  const [statsRows, reviewCountRows, favoritesRows, settings, taste] = await Promise.all([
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
      select id, movie_id, media_type, title, poster_path, release_date, status, rating, favorite,
             watched_at, updated_at, runtime_minutes, tv_manually_watched
      from public.entries
      where user_id = ${id}::uuid and favorite = true
      order by updated_at desc
      limit 12
    `,
    getSettings(id),
    getPreferences(id),
  ]);

  // Only the owner sees their watch time when the profile hides it. This read
  // never triggers TMDB backfill; that is an owner-only background job. Public
  // bases only read the aggregate when the owner allows it, so a hidden value
  // can never enter the shared cache.
  const watchMinutes = options.owner || settings.showWatchTime ? await getWatchMinutes(id) : 0;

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
    favorites: (favoritesRows as Row[]).map(mapEntry),
    taste,
    showWatchTime: settings.showWatchTime || options.owner,
  };
}

async function buildProfile(
  profile: Row,
  viewerId: string | null
): Promise<OwnProfile | PublicProfile> {
  const id = profile.id as string;
  const owner = viewerId === id;
  const base = owner
    ? await loadProfileBase(profile, { owner: true })
    : await cachedJson<PublicProfileBase>(
        `profile:base:v2:${id}:${await profileRevision(id)}`,
        { ttlSeconds: PROFILE_CACHE_TTL_SECONDS, staleSeconds: PROFILE_CACHE_STALE_SECONDS },
        async () => toPublicProfileBase(await loadProfileBase(profile, { owner: false }))
      );
  const reviews = await getReviewsByAuthor(id, viewerId, 12);
  return { ...base, reviews };
}

export async function getMyProfile(
  userId: string,
  viewerId: string | null
): Promise<OwnProfile | PublicProfile | null> {
  const [existing] = await getSql()`
    select id, username, display_name, bio, avatar_url, created_at
    from public.profiles where id = ${userId}::uuid
  `;
  const profile = existing ?? await ensureProfile(userId);
  return profile ? buildProfile(profile, viewerId) : null;
}

export async function getProfileByUsername(
  username: string,
  viewerId: string | null
): Promise<OwnProfile | PublicProfile | null> {
  const [profile] = await getSql()`
    select id, username, display_name, bio, avatar_url, created_at
    from public.profiles
    where lower(username) = lower(${username})
      and public.can_view_community_profile(id, ${viewerId}::uuid)
    limit 1
  `;
  if (!profile) return null;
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
  // Escape LIKE wildcards so `%`/`_` in the query match literally instead of
  // enumerating every public profile (this endpoint is unauthenticated).
  // Use '!' as the escape character: a backslash inside the SQL template
  // literal is dropped by JS before Postgres sees it.
  const pattern = `%${trimmed.replace(/[!%_]/g, (char) => `!${char}`)}%`;
  const rows = await sql`
    select id, username, display_name, avatar_url
    from public.profiles
    where (username ilike ${pattern} escape '!' or display_name ilike ${pattern} escape '!')
      and (${excludeId}::uuid is null or id <> ${excludeId}::uuid)
      and public.can_view_community_profile(id, ${excludeId}::uuid)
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
    releaseDate: row.release_date ? String(row.release_date).slice(0, 10) : null,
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
           rt.status as tag_status, rr.release_date
    from public.notifications n
    left join public.profiles p on p.id = n.actor_id
    left join public.review_tags rt on rt.review_id = n.review_id and rt.user_id = n.user_id
    left join public.release_reminders rr
      on rr.user_id = n.user_id and rr.movie_id = n.movie_id and rr.media_type = n.media_type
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
        or exists (
          select 1 from public.reviews r where r.id = n.review_id
            and public.can_view_community_review(r.user_id, n.user_id, r.status)
        )
      )
      and (n.type <> 'review_tag' or rt.review_id is not null)
      and (rt.status is distinct from 'pending' or coalesce((
        select allow_tagging from public.user_settings where user_id = n.user_id
      ), true))
      and (n.type <> 'review_tag' or coalesce((
        select tagging_notifications from public.user_settings where user_id = n.user_id
      ), true))
      and (n.type <> 'release_reminder' or coalesce((
        select release_reminders from public.user_settings where user_id = n.user_id
      ), true))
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
        or exists (
          select 1 from public.reviews r where r.id = n.review_id
            and public.can_view_community_review(r.user_id, n.user_id, r.status)
        )
      )
      and (n.type <> 'review_tag' or exists (
        select 1 from public.review_tags rt
        where rt.review_id = n.review_id and rt.user_id = n.user_id
          and (rt.status <> 'pending' or coalesce((
            select allow_tagging from public.user_settings where user_id = n.user_id
          ), true))
      ))
      and (n.type <> 'review_tag' or coalesce((
        select tagging_notifications from public.user_settings where user_id = n.user_id
      ), true))
      and (n.type <> 'release_reminder' or coalesce((
        select release_reminders from public.user_settings where user_id = n.user_id
      ), true))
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

export async function clearNotifications(userId: string): Promise<void> {
  const sql = getSql();
  // Clearing the inbox also dismisses tag invitations that were only
  // actionable through those notifications.
  await sql.transaction([
    sql`
      update public.review_tags
      set status = 'declined'
      where user_id = ${userId}::uuid and status = 'pending'
    `,
    sql`
      delete from public.notifications
      where user_id = ${userId}::uuid
    `,
  ]);
}
