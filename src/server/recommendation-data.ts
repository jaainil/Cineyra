import { getSql } from '@/server/db';
import { mapPreferences } from '@/server/preferences';
import type { FeedbackAction } from '@/server/recommendation-types';

type Signal = {
  movie_id: number;
  source: 'library' | 'review' | 'like';
  status: 'watched' | 'watchlist' | null;
  rating: number | null;
  favorite: boolean;
  verdict: string | null;
  vibes: unknown;
  genre_ratings: unknown;
  at: string;
};

export type WatchlistSeed = {
  movieId: number;
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  updatedAt: string;
};

export type RecommendationFeedbackRow = {
  movieId: number;
  action: FeedbackAction;
  createdAt: string;
};

export async function getRecommendationInputs(userId: string) {
  const sql = getSql();
  const [row] = await sql`
    with taste as (
      select industries, languages, genres, directors, moods, country,
             onboarding_completed, discovery_level, updated_at
      from public.user_preferences
      where user_id = ${userId}::uuid
    ), library as (
      select movie_id, 'library' as source, status, rating, favorite,
             null::text as verdict, null::jsonb as vibes, null::jsonb as genre_ratings,
             updated_at as at
      from public.entries
      where user_id = ${userId}::uuid and media_type = 'movie'
      order by favorite desc, (rating is not null) desc, updated_at desc, movie_id
      limit 100
    ), reviews as (
      select movie_id, 'review' as source, null::text as status, rating, false as favorite,
             verdict, to_jsonb(vibes) as vibes, genre_ratings, updated_at as at
      from public.reviews
      where user_id = ${userId}::uuid and media_type = 'movie'
      order by updated_at desc, movie_id
      limit 60
    ), likes as (
      select r.movie_id, 'like' as source, null::text as status, null::int as rating,
             false as favorite, null::text as verdict, null::jsonb as vibes,
             null::jsonb as genre_ratings, l.created_at as at
      from public.review_likes l
      join public.reviews r on r.id = l.review_id
      where l.user_id = ${userId}::uuid and r.media_type = 'movie'
        and public.can_view_community_review(r.user_id, l.user_id, r.status)
      order by l.created_at desc, l.review_id
      limit 20
    ), feedback as (
      select movie_id, action, created_at
      from public.recommendation_feedback
      where user_id = ${userId}::uuid
      order by created_at desc
      limit 200
    ), watchlist as (
      select movie_id, title, poster_path, release_date, updated_at
      from public.entries
      where user_id = ${userId}::uuid and media_type = 'movie' and status = 'watchlist'
      order by updated_at desc, movie_id
      limit 20
    )
    select (select to_jsonb(taste) from taste) as taste,
           coalesce((select jsonb_agg(signals) from (
             select * from library union all select * from reviews union all select * from likes
           ) signals), '[]'::jsonb) as signals,
           coalesce((select jsonb_agg(feedback) from feedback), '[]'::jsonb) as feedback,
           coalesce((select jsonb_agg(watchlist) from watchlist), '[]'::jsonb) as watchlist,
           coalesce((select metadata from public.user_events
             where user_id = ${userId}::uuid and event_type = 'starter_films'
             order by created_at desc, id desc limit 1
           ), '[]'::jsonb) as starter_films
  `;
  return {
    taste: row.taste ? mapPreferences(row.taste) : null,
    signals: (row.signals ?? []) as Signal[],
    feedback: ((row.feedback ?? []) as Record<string, any>[]).map((item) => ({
      movieId: Number(item.movie_id),
      action: item.action as FeedbackAction,
      createdAt: String(item.created_at),
    })) satisfies RecommendationFeedbackRow[],
    watchlist: ((row.watchlist ?? []) as Record<string, any>[]).map((item) => ({
      movieId: Number(item.movie_id),
      title: String(item.title),
      posterPath: item.poster_path ?? null,
      releaseDate: item.release_date ?? null,
      updatedAt: String(item.updated_at),
    })) satisfies WatchlistSeed[],
    starterMovieIds: Array.isArray(row.starter_films)
      ? row.starter_films.filter((id): id is number =>
          typeof id === 'number' && Number.isInteger(id) && id > 0
        )
      : [],
  };
}

/** Community emotional fingerprint for a bounded candidate set. */
export async function getCommunityVibes(movieIds: number[]) {
  if (!movieIds.length) return new Map<number, Map<string, number>>();
  const sql = getSql();
  const rows = await sql`
    select movie_id, labels.label as label, count(*)::int as count
    from public.reviews
    cross join lateral unnest(vibes) as labels(label)
    where status = 'published' and media_type = 'movie'
      and public.can_view_community_review(user_id, null::uuid, status)
      and movie_id = any(${movieIds}::int[])
    group by movie_id, labels.label
  `;
  const stats = new Map<number, Map<string, number>>();
  for (const row of rows as Record<string, any>[]) {
    const movieId = Number(row.movie_id);
    const labels = stats.get(movieId) ?? new Map<string, number>();
    labels.set(String(row.label), Number(row.count));
    stats.set(movieId, labels);
  }
  return stats;
}

/** Aggregate genre execution scores across the community, Bayesian-smoothed. */
export async function getCommunityGenreCraft(movieIds: number[]) {
  if (!movieIds.length) return new Map<number, Map<string, { score: number; count: number }>>();
  const sql = getSql();
  const rows = await sql`
    select r.movie_id, entry.key as genre,
           avg((entry.value)::numeric)::float as score,
           count(*)::int as count
    from public.reviews r
    cross join lateral jsonb_each_text(r.genre_ratings) as entry(key, value)
    where r.status = 'published' and r.media_type = 'movie'
      and public.can_view_community_review(r.user_id, null::uuid, r.status)
      and r.movie_id = any(${movieIds}::int[])
    group by r.movie_id, entry.key
  `;
  const stats = new Map<number, Map<string, { score: number; count: number }>>();
  for (const row of rows as Record<string, any>[]) {
    const movieId = Number(row.movie_id);
    const genres = stats.get(movieId) ?? new Map<string, { score: number; count: number }>();
    genres.set(String(row.genre), { score: Number(row.score), count: Number(row.count) });
    stats.set(movieId, genres);
  }
  return stats;
}

/** Check only retrieved candidates; anything already seen or rejected never resurfaces. */
export async function getRecommendationExclusions(userId: string, candidateIds: number[]) {
  if (!candidateIds.length) return new Set<number>();
  const sql = getSql();
  const rows = await sql`
    select movie_id from public.entries
    where user_id = ${userId}::uuid and media_type = 'movie' and movie_id = any(${candidateIds}::int[])
    union
    select movie_id from public.reviews
    where user_id = ${userId}::uuid and media_type = 'movie' and movie_id = any(${candidateIds}::int[])
    union
    select movie_id from public.recommendation_feedback
    where user_id = ${userId}::uuid and movie_id = any(${candidateIds}::int[])
      and action in ('less_like_this', 'not_interested', 'already_watched')
  `;
  return new Set(rows.map((row) => Number(row.movie_id)));
}

export type { Signal };
