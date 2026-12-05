import { api } from '@/lib/api';
import type {
  ContextualRecommendation,
  RecommendationContext,
  RecommendationFeed,
} from '@/types/movie';
import type { FeedbackAction } from '@/lib/recommendation-feedback';

export async function submitRecommendationFeedback(
  movieId: number,
  action: FeedbackAction,
  options: { surface?: string; context?: Record<string, unknown> } = {}
) {
  return api<{ ok: boolean }>('/api/recommendations/feedback', {
    method: 'POST',
    body: {
      movieId,
      action,
      surface: options.surface ?? 'home',
      context: options.context ?? {},
    },
  });
}

export function logRecommendationImpressions(feed: RecommendationFeed, surface = 'home') {
  if (!feed.personalized) return Promise.resolve();
  const rails = [
    ...(feed.hero ? [{ key: `${surface}:hero`, movieIds: [feed.hero.id] }] : []),
    ...feed.rails.map((rail) => ({ key: `${surface}:${rail.key}`, movieIds: rail.movies.map((movie) => movie.id) })),
  ];
  return api<{ ok: boolean }>('/api/recommendations/impressions', {
    method: 'POST',
    body: { requestId: feed.requestId, modelVersion: feed.modelVersion, rails },
  });
}

export function logContextualImpressions(result: ContextualRecommendation) {
  if (!result?.items?.length) return Promise.resolve();
  return api<{ ok: boolean }>('/api/recommendations/impressions', {
    method: 'POST',
    body: {
      requestId: result.requestId,
      modelVersion: result.modelVersion,
      rails: [{ key: 'for-you:contextual', movieIds: result.items.map((movie) => movie.id) }],
    },
  });
}

export async function getContextualRecommendations(context: RecommendationContext) {
  const params = new URLSearchParams();
  if (context.moods.length) params.set('moods', context.moods.join(','));
  if (context.maxRuntime) params.set('maxRuntime', String(context.maxRuntime));
  if (context.company) params.set('company', context.company);
  params.set('exploration', String(context.exploration));
  return api<ContextualRecommendation>(`/api/recommendations/contextual?${params.toString()}`, { timeoutMs: 30_000 });
}
