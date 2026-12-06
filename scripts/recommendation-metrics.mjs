#!/usr/bin/env node
/**
 * Stage 1 recommendation health report.
 *
 * Use the first logged exposure to attribute each user–movie outcome once.
 * These are logged lineups; they do not prove that a poster was in the viewport.
 * It reads no private review text.
 */
import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not configured. Run with --env-file=.env.local.');
  process.exit(1);
}
const sql = neon(url);

const [exposure, feedback, conversion, rails] = await Promise.all([
  sql`
    select count(*)::int as impressions,
           count(distinct user_id)::int as users,
           count(distinct movie_id)::int as titles,
           min(shown_at) as first_shown,
           max(shown_at) as last_shown
    from public.recommendation_impressions
  `,
  sql`
    select action, count(*)::int as count
    from public.recommendation_feedback
    group by action
    order by count desc, action
  `,
  sql`
    with shown as (
      select distinct on (user_id, movie_id) user_id, movie_id, shown_at,
             coalesce(model_version, 'unknown') as model_version
      from public.recommendation_impressions
      order by user_id, movie_id, shown_at, id
    ), outcomes as (
      select shown.user_id, shown.model_version,
        exists(
          select 1 from public.entries e
          where e.user_id = shown.user_id and e.movie_id = shown.movie_id
            and e.media_type = 'movie' and e.status = 'watched'
            and e.watched_at > shown.shown_at
        ) as watched_after,
        exists(
          select 1 from public.reviews r
          where r.user_id = shown.user_id and r.movie_id = shown.movie_id
            and r.media_type = 'movie' and r.created_at > shown.shown_at
            and (r.verdict in ('go_for_it', 'perfection') or (r.verdict is null and r.rating >= 8))
        ) as positive_after
      from shown
    )
    select model_version, grouping(model_version) as is_total,
           count(distinct user_id)::int as exposed_users,
           count(*)::int as recommended_titles,
           count(*) filter (where watched_after)::int as watched_after,
           count(*) filter (where watched_after and positive_after)::int as satisfied
    from outcomes
    group by grouping sets ((), (model_version))
    order by is_total desc, model_version
  `,
  sql`
    select rail_key, count(*)::int as impressions
    from public.recommendation_impressions
    group by rail_key
    order by impressions desc, rail_key
    limit 20
  `,
]);

const [exposureRow] = exposure;
const [total, ...versions] = conversion;

function summarize(row) {
  const watched = Number(row?.watched_after ?? 0);
  const satisfied = Number(row?.satisfied ?? 0);
  const recommended = Number(row?.recommended_titles ?? 0);
  const users = Number(row?.exposed_users ?? 0);
  return {
    exposedUsers: users,
    recommendedTitles: recommended,
    watchedAfterRecommendation: watched,
    satisfiedDiscoveries: satisfied,
    satisfiedPerExposedUser: users ? satisfied / users : 0,
    satisfiedRate: recommended ? satisfied / recommended : 0,
  };
}

console.log(JSON.stringify({
  generatedAt: new Date().toISOString(),
  northStar: summarize(total),
  byModelVersion: versions.map((row) => ({ modelVersion: row.model_version, ...summarize(row) })),
  exposure: exposureRow,
  feedback,
  rails,
}, null, 2));
