#!/usr/bin/env node
/**
 * Stage 1 recommendation health report.
 *
 * Measures exposure, explicit feedback and the first version of the north-star
 * metric: a recommended title that was later watched and reviewed positively.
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
      select user_id, movie_id, min(shown_at) as shown_at
      from public.recommendation_impressions
      group by user_id, movie_id
    ), outcomes as (
      select shown.user_id, shown.movie_id,
        exists(
          select 1 from public.entries e
          where e.user_id = shown.user_id and e.movie_id = shown.movie_id
            and e.media_type = 'movie' and e.status = 'watched'
            and e.updated_at > shown.shown_at
        ) as watched_after,
        exists(
          select 1 from public.reviews r
          where r.user_id = shown.user_id and r.movie_id = shown.movie_id
            and r.media_type = 'movie' and r.updated_at > shown.shown_at
            and (r.rating >= 8 or r.verdict in ('go_for_it', 'perfection'))
        ) as positive_after
      from shown
    )
    select count(*)::int as recommended_titles,
           count(*) filter (where watched_after)::int as watched_after,
           count(*) filter (where positive_after)::int as positive_after
    from outcomes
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
const [conversionRow] = conversion;
const watched = Number(conversionRow?.watched_after ?? 0);
const positive = Number(conversionRow?.positive_after ?? 0);
const recommended = Number(conversionRow?.recommended_titles ?? 0);

console.log(JSON.stringify({
  generatedAt: new Date().toISOString(),
  northStar: {
    recommendedTitles: recommended,
    watchedAfterRecommendation: watched,
    positiveAfterRecommendation: positive,
    positiveRate: recommended ? positive / recommended : 0,
  },
  exposure: exposureRow,
  feedback,
  rails,
}, null, 2));
