import { VIBES } from '@/lib/vibes';
import type { RecommendationCompany, RecommendationContext } from '@/types/movie';

export const MODEL_VERSION = 'taste-engine-v2.1';

export type CommunityMood = { counts: Map<string, number>; reviewerCount: number };

export type { FeedbackAction } from '@/lib/recommendation-feedback';

const COMPANIES: RecommendationCompany[] = ['solo', 'partner', 'friends', 'family'];

export function readCompany(value: unknown): RecommendationCompany | null {
  return typeof value === 'string' && (COMPANIES as string[]).includes(value)
    ? (value as RecommendationCompany)
    : null;
}

export function readRecommendationContext(raw: Record<string, unknown>): RecommendationContext {
  const rawMoods = Array.isArray(raw.moods) ? raw.moods : [];
  const moods = VIBES.filter((vibe) => rawMoods.includes(vibe)).slice(0, 4);
  const runtime = Number(raw.maxRuntime);
  const exploration = raw.exploration == null || raw.exploration === '' ? NaN : Number(raw.exploration);
  return {
    moods,
    maxRuntime: Number.isFinite(runtime) && runtime >= 45 && runtime <= 300
      ? Math.round(runtime)
      : null,
    company: readCompany(raw.company),
    exploration: Number.isFinite(exploration)
      ? Math.max(0, Math.min(100, Math.round(exploration)))
      : 25,
  };
}
