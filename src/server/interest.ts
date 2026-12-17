import { DEFAULT_COUNTRY_CODE } from '@/constants/countries';
import { getSql } from '@/server/db';
import { getInterestCandidates, getMovieSummary } from '@/server/tmdb';
import type { InterestFeed, InterestWindow } from '@/types/movie';

const WINDOW_DAYS: Record<InterestWindow, number | null> = {
  week: 7,
  month: 30,
  quarter: 90,
  year: 365,
  all: null,
};

type ActivityRow = { movie_id: number; count: number };

async function getCommunityCounts(window: InterestWindow) {
  const days = WINDOW_DAYS[window];
  const sql = getSql();

  const rows = days
    ? await sql`
        select movie_id, count(*)::int as count
        from public.reviews
        where media_type = 'movie' and status = 'published'
          and created_at >= now() - (${days} * interval '1 day')
          and public.can_view_community_review(user_id, null::uuid, status)
        group by movie_id
        order by count desc limit 100
      `
    : await sql`
        select movie_id, count(*)::int as count
        from public.reviews
        where media_type = 'movie' and status = 'published'
          and public.can_view_community_review(user_id, null::uuid, status)
        group by movie_id
        order by count desc limit 100
      `;

  const counts = new Map<number, number>();
  for (const row of rows as ActivityRow[]) {
    counts.set(Number(row.movie_id), Number(row.count));
  }
  return counts;
}

/**
 * Blends real community activity in the selected window with TMDB popularity.
 * Public reviews get a meaningful boost without letting one review distort
 * the list too much.
 */
export async function getMostInterested(
  window: InterestWindow,
  country: string = DEFAULT_COUNTRY_CODE
): Promise<InterestFeed> {
  const [{ movies, source }, communityCounts] = await Promise.all([
    getInterestCandidates(window, country),
    getCommunityCounts(window).catch(() => new Map<number, number>()),
  ]);

  const candidates = new Map(movies.map((movie) => [movie.id, movie]));
  const communityTitles = await Promise.allSettled(
    [...communityCounts.keys()].filter((id) => !candidates.has(id)).slice(0, 12).map((id) => getMovieSummary(id))
  );
  for (const title of communityTitles) {
    if (title.status === 'fulfilled') candidates.set(title.value.id, title.value);
  }
  const unique = [...candidates.values()];
  const maxPopularity = Math.max(...unique.map((movie) => movie.popularity), 1);

  const ranked = unique
    .map((movie) => {
      const communityCount = communityCounts.get(movie.id) ?? 0;
      return {
        movie,
        communityCount,
        score:
          (movie.popularity / maxPopularity) * 60 +
          communityCount * 12 +
          movie.voteAverage / 2,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 20)
    .map((entry) => ({ ...entry.movie, communityCount: entry.communityCount }));

  return { window, movies: ranked, source };
}
