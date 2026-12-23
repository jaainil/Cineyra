import { getSql } from '@/server/db';
import { mapPreferences } from '@/server/preferences';
import type { CommunityMood, FeedbackAction } from '@/server/recommendation-types';
import type { RawSignal } from '@/server/taste-dna';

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
        and (favorite or rating is not null)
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
      from (
        select distinct on (movie_id) movie_id, action, created_at, id
        from public.recommendation_feedback
        where user_id = ${userId}::uuid and action <> 'already_watched'
        order by movie_id, created_at desc, id desc
      ) latest
      order by created_at desc, id desc
      limit 200
    ), watchlist as (
      select movie_id, title, poster_path, release_date, updated_at
      from public.entries
      where user_id = ${userId}::uuid and media_type = 'movie' and status = 'watchlist'
      order by updated_at desc, movie_id
      limit 20
    ), starter as (
      select metadata, created_at from public.user_events
      where user_id = ${userId}::uuid and event_type = 'starter_films'
      order by created_at desc, id desc limit 1
    )
    select (select to_jsonb(taste) from taste) as taste,
           coalesce((select jsonb_agg(signals) from (
             select * from library union all select * from reviews union all select * from likes
           ) signals), '[]'::jsonb) as signals,
           coalesce((select jsonb_agg(feedback) from feedback), '[]'::jsonb) as feedback,
           coalesce((select jsonb_agg(watchlist order by updated_at desc, movie_id) from watchlist), '[]'::jsonb) as watchlist,
           (select metadata from starter) as starter_films,
           (select created_at from starter) as starter_at
  `;
  return {
    taste: row.taste ? mapPreferences(row.taste) : null,
    signals: (row.signals ?? []) as RawSignal[],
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
    starterAt: row.starter_at ? new Date(row.starter_at).toISOString() : undefined,
  };
}

/** Both aggregates use the same public review snapshot and DB round trip. */
export async function getCommunityFeatures(movieIds: number[]) {
  const moods = new Map<number, CommunityMood>();
  const craft = new Map<number, Map<string, { score: number; count: number }>>();
  if (!movieIds.length) return { moods, craft };
  const sql = getSql();
  const rows = await sql`
    with visible as (
      select movie_id, vibes, genre_ratings
      from public.reviews
      where status = 'published' and media_type = 'movie'
        and movie_id = any(${movieIds}::int[])
        and public.can_view_community_review(user_id, null::uuid, status)
    ), tagged as (
      select movie_id, vibes, count(*) over (partition by movie_id) as reviewers
      from visible
      where cardinality(vibes) > 0
    )
    select t.movie_id, tags.label, count(*)::int as count,
           max(t.reviewers)::float as value, 'mood' as feature
    from tagged t
    cross join lateral (select distinct unnest(t.vibes) as label) tags
    group by t.movie_id, tags.label
    union all
    select v.movie_id, lower(trim(entry.key)), count(*)::int,
           avg(entry.value::numeric)::float, 'craft'
    from visible v
    cross join lateral jsonb_each_text(v.genre_ratings) as entry(key, value)
    where entry.value ~ '^(10|[1-9])$'
    group by v.movie_id, lower(trim(entry.key))
  `;
  for (const row of rows) {
    const movieId = Number(row.movie_id);
    if (row.feature === 'mood') {
      const mood = moods.get(movieId) ?? { counts: new Map<string, number>(), reviewerCount: Number(row.value) };
      mood.counts.set(String(row.label), Number(row.count));
      moods.set(movieId, mood);
    } else {
      const genres = craft.get(movieId) ?? new Map<string, { score: number; count: number }>();
      genres.set(String(row.label), { score: Number(row.value), count: Number(row.count) });
      craft.set(movieId, genres);
    }
  }
  return { moods, craft };
}

/** Check only retrieved candidates. Saved films are eligible for the watchlist rail only. */
export async function getRecommendationExclusions(userId: string, candidateIds: number[]) {
  const excluded = new Set<number>();
  const saved = new Set<number>();
  if (!candidateIds.length) return { excluded, saved };
  const sql = getSql();
  const rows = await sql`
    with candidates as (select unnest(${candidateIds}::int[]) as movie_id),
    feedback as (
      select distinct on (f.movie_id) f.movie_id, f.action
      from public.recommendation_feedback f join candidates c using (movie_id)
      where f.user_id = ${userId}::uuid and f.action <> 'already_watched'
      order by f.movie_id, f.created_at desc, f.id desc
    )
    select e.movie_id, e.status = 'watchlist' as saved
    from public.entries e join candidates c using (movie_id)
    where e.user_id = ${userId}::uuid and e.media_type = 'movie'
    union all
    select r.movie_id, false
    from public.reviews r join candidates c using (movie_id)
    where r.user_id = ${userId}::uuid and r.media_type = 'movie'
    union all
    select movie_id, false from feedback where action in ('less_like_this', 'not_interested')
    union all
    select f.movie_id, false
    from public.recommendation_feedback f join candidates c using (movie_id)
    where f.user_id = ${userId}::uuid and f.action = 'already_watched'
  `;
  for (const row of rows) {
    (row.saved ? saved : excluded).add(Number(row.movie_id));
  }
  return { excluded, saved };
}

/**
 * Days in the last two weeks each candidate was already shown. Lineups log once
 * per session, so distinct days measure "seen and skipped" better than rows.
 */
export async function getRecentExposure(userId: string, candidateIds: number[]) {
  const days = new Map<number, number>();
  if (!candidateIds.length) return days;
  const rows = await getSql()`
    select movie_id, count(distinct shown_at::date)::int as days
    from public.recommendation_impressions
    where user_id = ${userId}::uuid and shown_at > now() - interval '14 days'
      and movie_id = any(${candidateIds}::int[])
    group by movie_id
  `;
  for (const row of rows) days.set(Number(row.movie_id), Number(row.days));
  return days;
}
