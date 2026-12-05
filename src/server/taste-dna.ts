import { GENRE_BY_ID } from '@/constants/genres';
import { INDUSTRY_BY_KEY } from '@/constants/industries';
import { languageLabel } from '@/constants/taste';
import { VIBES, readVibes, type Vibe } from '@/lib/vibes';
import type { FeedbackAction } from '@/server/recommendation-types';
import type {
  MovieSummary,
  TasteDna,
  TasteDnaBar,
  TasteProfile,
} from '@/types/movie';

const DAY_MS = 86_400_000;
const DECAY_DAYS = 180;
const K = 1.5;

const VERDICT_SCORE: Record<string, number> = {
  bakwaas: -0.9,
  time_pass: 0,
  go_for_it: 0.6,
  perfection: 1,
};

const VERDICT_CONFIDENCE: Record<string, number> = {
  bakwaas: 0.9,
  time_pass: 0.8,
  go_for_it: 0.85,
  perfection: 0.95,
};

const GENRE_ID_BY_NAME = new Map(
  [...GENRE_BY_ID.values()].map((genre) => [genre.name.toLowerCase(), genre])
);

export type RawSignal = {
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

export type ConsolidatedSignal = {
  movieId: number;
  score: number;
  confidence: number;
  ageDays: number;
  at: string;
  rating: number | null;
  favorite: boolean;
  status: 'watched' | 'watchlist' | null;
  verdict: string | null;
  vibes: Vibe[];
  genreRatings: Record<string, number>;
  sources: string[];
};

type Affinity = { sum: number; total: number; count: number };

export type TasteDnaProfile = {
  dna: TasteDna;
  genres: Map<number, Affinity>;
  emotions: Map<Vibe, Affinity>;
  industries: Map<string, Affinity>;
  languages: Map<string, Affinity>;
  negativeGenres: Map<number, Affinity>;
  sampleSize: number;
  confidence: number;
  seeds: { movie: MovieSummary; signal: ConsolidatedSignal }[];
};

function clamp(value: number, min = 0, max = 1) {
  return Math.max(min, Math.min(max, value));
}

function ratingScore(rating: number) {
  if (rating >= 7) return (rating - 6) / 4;
  if (rating <= 4) return -(5 - rating) / 4;
  return 0;
}

function decay(ageDays: number) {
  return Math.pow(0.5, Math.max(0, ageDays) / DECAY_DAYS);
}

export function readGenreRatings(value: unknown): Record<string, number> {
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

/**
 * One consolidated relationship per user and movie. A favourite, a 10/10, a
 * Perfection verdict and a like are correlated opinions, not four signals.
 */
export function consolidateSignals(
  rawSignals: RawSignal[],
  options: {
    starterMovieIds?: number[];
    feedback?: { movieId: number; action: FeedbackAction }[];
    now?: number;
  } = {}
): ConsolidatedSignal[] {
  const now = options.now ?? Date.now();
  // Normalise against one rating per movie so a library rating and the matching
  // review do not count the same opinion twice.
  const ratingByMovie = new Map<number, number>();
  for (const signal of rawSignals) {
    if (signal.rating !== null) ratingByMovie.set(signal.movie_id, signal.rating);
  }
  const ratings = [...ratingByMovie.values()];

  const mean = ratings.length
    ? ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length
    : 6;
  const spread = ratings.length > 1
    ? Math.sqrt(
        ratings.reduce((sum, rating) => sum + Math.pow(rating - mean, 2), 0) /
          ratings.length
      )
    : 1.5;

  const merged = new Map<number, ConsolidatedSignal>();

  for (const source of rawSignals) {
    const parsedAt = source.at ? new Date(source.at) : new Date(now);
    const at = Number.isFinite(parsedAt.getTime()) ? parsedAt : new Date(now);
    const ageDays = Math.max(0, (now - at.getTime()) / DAY_MS);
    let score = 0;
    let confidence = 0.2;
    let positive = false;
    let negative = false;

    if (source.source === 'review' || source.rating !== null) {
      const rating = source.rating;
      if (rating !== null && rating !== undefined) {
        const absolute = clamp((rating - 5.5) / 4.5, -1, 1);
        const normalized = clamp((rating - mean) / Math.max(1.5, spread * 1.5), -1, 1);
        score = absolute * 0.6 + normalized * 0.4;
        confidence = 0.65;
        positive ||= score > 0.05;
        negative ||= score < -0.05;
      }
    }

    if (source.verdict && VERDICT_SCORE[source.verdict] !== undefined) {
      const verdictScore = VERDICT_SCORE[source.verdict];
      if (source.rating === null || Math.abs(verdictScore) >= Math.abs(score)) {
        score = verdictScore;
      }
      confidence = Math.max(confidence, VERDICT_CONFIDENCE[source.verdict] ?? 0.75);
      positive ||= verdictScore > 0.05;
      negative ||= verdictScore < -0.05;
    }

    if (source.favorite) {
      score = Math.max(score, 0.9);
      confidence = Math.max(confidence, 0.9);
      positive = true;
    } else if (source.source === 'like') {
      score = Math.max(score, 0.45);
      confidence = Math.max(confidence, 0.4);
      positive = true;
    } else if (source.status === 'watched' && source.rating === null && !source.verdict) {
      score = Math.max(score, 0.1);
      confidence = Math.max(confidence, 0.3);
    } else if (source.status === 'watchlist' && source.rating === null && !source.favorite) {
      // Intent, not taste: kept for the watchlist rail, deliberately weak here.
      score = Math.max(score, 0.12);
      confidence = Math.max(confidence, 0.15);
    }

    const current = merged.get(source.movie_id);
    if (!current) {
      merged.set(source.movie_id, {
        movieId: source.movie_id,
        score,
        confidence,
        ageDays,
        at: at.toISOString(),
        rating: source.rating,
        favorite: source.favorite,
        status: source.status,
        verdict: source.verdict,
        vibes: readVibes(source.vibes),
        genreRatings: readGenreRatings(source.genre_ratings),
        sources: [source.source],
      });
      continue;
    }

    // Correlated actions must not double count. Keep the strongest opinion and
    // the highest confidence, while preserving supporting metadata.
    if (source.rating !== null && current.rating === null) current.rating = source.rating;
    current.favorite ||= source.favorite;
    current.status ||= source.status;
    current.verdict ||= source.verdict;
    if (!current.vibes.length) current.vibes = readVibes(source.vibes);
    if (!Object.keys(current.genreRatings).length) {
      current.genreRatings = readGenreRatings(source.genre_ratings);
    }
    if (!current.sources.includes(source.source)) current.sources.push(source.source);
    current.confidence = Math.max(current.confidence, confidence);
    current.ageDays = Math.min(current.ageDays, ageDays);
    if (negative) current.score = Math.min(current.score, score);
    else if (positive || Math.abs(score) > Math.abs(current.score)) {
      current.score = Math.abs(score) > Math.abs(current.score) ? score : current.score;
    }
  }

  for (const movieId of options.starterMovieIds ?? []) {
    const current = merged.get(movieId);
    if (current) {
      current.score = Math.max(current.score, 0.9);
      current.confidence = Math.max(current.confidence, 0.35);
      if (!current.sources.includes('starter')) current.sources.push('starter');
    } else {
      merged.set(movieId, {
        movieId,
        score: 0.9,
        confidence: 0.35,
        ageDays: 90,
        at: new Date(now - 90 * DAY_MS).toISOString(),
        rating: null,
        favorite: false,
        status: null,
        verdict: null,
        vibes: [],
        genreRatings: {},
        sources: ['starter'],
      });
    }
  }

  for (const item of options.feedback ?? []) {
    if (item.action === 'already_watched') continue;
    const current = merged.get(item.movieId) ?? {
      movieId: item.movieId,
      score: 0,
      confidence: 0,
      ageDays: 30,
      at: new Date(now).toISOString(),
      rating: null,
      favorite: false,
      status: null,
      verdict: null,
      vibes: [],
      genreRatings: {},
      sources: [],
    };
    if (item.action === 'more_like_this') {
      current.score = Math.max(current.score, 0.8);
      current.confidence = Math.max(current.confidence, 0.7);
    } else {
      current.score = Math.min(current.score, -0.9);
      current.confidence = Math.max(current.confidence, 0.8);
    }
    if (!current.sources.includes('feedback')) current.sources.push('feedback');
    merged.set(item.movieId, current);
  }

  return [...merged.values()]
    .filter((signal) => signal.score !== 0 || signal.favorite)
    .sort((a, b) =>
      Math.abs(b.score) * b.confidence * decay(b.ageDays) -
      Math.abs(a.score) * a.confidence * decay(a.ageDays)
    );
}

function add(map: Map<string, Affinity>, key: string, value: number, weight: number) {
  if (!key || !Number.isFinite(value) || !Number.isFinite(weight) || weight <= 0) return;
  const current = map.get(key) ?? { sum: 0, total: 0, count: 0 };
  current.sum += clamp(value, -1, 1) * weight;
  current.total += weight;
  current.count += 1;
  map.set(key, current);
}

function addGenre(map: Map<number, Affinity>, id: number, value: number, weight: number) {
  if (!GENRE_BY_ID.has(id) || !Number.isFinite(value) || !Number.isFinite(weight) || weight <= 0) {
    return;
  }
  const current = map.get(id) ?? { sum: 0, total: 0, count: 0 };
  current.sum += clamp(value, -1, 1) * weight;
  current.total += weight;
  current.count += 1;
  map.set(id, current);
}

function affinityOf(entry: Affinity | undefined) {
  if (!entry || entry.total <= 0) return 0.5;
  return clamp(0.5 + (entry.sum / entry.total) / 2, 0, 1);
}

function confidenceOf(entry: Affinity | undefined) {
  if (!entry || entry.total <= 0) return 0;
  return clamp(entry.total / (entry.total + K), 0, 0.95);
}

function bars(
  map: Map<string, Affinity>,
  label: (key: string) => string,
  options: { positive?: boolean; limit?: number } = {}
) {
  const { positive = true, limit = 6 } = options;
  return [...map.entries()]
    .map(([key, entry]): TasteDnaBar => ({
      key,
      label: label(key),
      affinity: affinityOf(entry),
      confidence: confidenceOf(entry),
      count: entry.count,
    }))
    .filter((bar) => (positive ? bar.affinity > 0.5 : bar.affinity < 0.5))
    .sort((a, b) => positive
      ? b.affinity - a.affinity || b.confidence - a.confidence
      : a.affinity - b.affinity || b.confidence - a.confidence)
    .slice(0, limit);
}

function industryForLanguage(language: string) {
  return [...INDUSTRY_BY_KEY.values()].filter((industry) => industry.language === language);
}

export function buildTasteProfile(input: {
  taste: TasteProfile | null;
  signals: ConsolidatedSignal[];
  seeds: { movie: MovieSummary; signal: ConsolidatedSignal }[];
  communityVibes?: Map<number, Map<string, number>>;
  updatedAt?: string | null;
}): TasteDnaProfile {
  const genreMap = new Map<number, Affinity>();
  const emotionMap = new Map<Vibe, Affinity>();
  const industryMap = new Map<string, Affinity>();
  const languageMap = new Map<string, Affinity>();
  const negativeGenreMap = new Map<number, Affinity>();

  const taste = input.taste;
  for (const genre of taste?.genres ?? []) {
    addGenre(genreMap, genre.id, 0.55, 0.3);
  }
  for (const key of taste?.industries ?? []) {
    add(industryMap as unknown as Map<string, Affinity>, key, 0.55, 0.3);
  }
  for (const code of taste?.languages ?? []) {
    add(languageMap as unknown as Map<string, Affinity>, code, 0.55, 0.3);
  }
  for (const mood of taste?.moods ?? []) {
    add(emotionMap as unknown as Map<string, Affinity>, mood, 0.55, 0.3);
  }

  for (const signal of input.signals) {
    const weight = signal.confidence * decay(signal.ageDays);
    for (const [name, value] of Object.entries(signal.genreRatings)) {
      const genre = GENRE_ID_BY_NAME.get(name.trim().toLowerCase());
      if (!genre) continue;
      const genreValue = clamp((value - 5.5) / 4.5, -1, 1);
      const combined = signal.score * 0.35 + genreValue * 0.65;
      if (combined >= 0) addGenre(genreMap, genre.id, combined, weight * 0.6);
      else addGenre(negativeGenreMap, genre.id, combined, weight * 0.6);
    }
    for (const vibe of signal.vibes) {
      if (signal.score >= 0) add(emotionMap as unknown as Map<string, Affinity>, vibe, signal.score, weight * 0.8);
      else add(emotionMap as unknown as Map<string, Affinity>, vibe, signal.score, weight * 0.3);
    }
  }

  for (const { movie, signal } of input.seeds) {
    const weight = signal.confidence * decay(signal.ageDays);
    for (const genre of movie.genreIds) {
      if (signal.score >= 0) {
        addGenre(genreMap, genre, signal.score, weight * 0.7);
      } else {
        addGenre(negativeGenreMap, genre, signal.score, weight * 0.7);
      }
    }
    const industries = industryForLanguage(movie.originalLanguage);
    for (const industry of industries) {
      add(industryMap as unknown as Map<string, Affinity>, industry.key, signal.score, weight * 0.6);
    }
    add(languageMap as unknown as Map<string, Affinity>, movie.originalLanguage, signal.score, weight * 0.6);

    // Community mood of a loved film is a useful proxy when the viewer did
    // not tag vibes themselves. We never infer aversion from a disliked film.
    if (signal.score > 0.15) {
      const community = input.communityVibes?.get(movie.id);
      if (community) {
        const total = [...community.values()].reduce((sum, count) => sum + count, 0);
        // One review should not define a film's emotional fingerprint.
        const evidence = Math.min(1, total / 8);
        if (total > 0) {
          for (const vibe of VIBES) {
            const count = community.get(vibe) ?? 0;
            if (!count) continue;
            add(emotionMap as unknown as Map<string, Affinity>, vibe,
              signal.score, weight * (count / total) * 0.65 * evidence);
          }
        }
      }
    }
  }

  const dna: TasteDna = {
    genres: bars(genreMap as unknown as Map<string, Affinity>, (key) =>
      GENRE_BY_ID.get(Number(key))?.name ?? key
    ),
    emotions: bars(emotionMap as unknown as Map<string, Affinity>, (key) => key),
    industries: bars(industryMap as unknown as Map<string, Affinity>, (key) =>
      INDUSTRY_BY_KEY.get(key)?.label ?? key
    ),
    languages: bars(languageMap as unknown as Map<string, Affinity>, languageLabel),
    negativeGenres: bars(negativeGenreMap as unknown as Map<string, Affinity>, (key) =>
      GENRE_BY_ID.get(Number(key))?.name ?? key,
      { positive: false, limit: 4 }
    ),
    sampleSize: input.signals.length,
    confidence: clamp(input.signals.length / (input.signals.length + 8), 0.05, 0.95),
    updatedAt: input.updatedAt ?? new Date().toISOString(),
  };

  return {
    dna,
    genres: genreMap,
    emotions: emotionMap,
    industries: industryMap,
    languages: languageMap,
    negativeGenres: negativeGenreMap,
    sampleSize: input.signals.length,
    confidence: dna.confidence,
    seeds: input.seeds,
  };
}

/** 0..1 affinity. Neutral is 0.5; absent keys are neutral. */
export function affinity(map: Map<string, Affinity> | Map<number, Affinity> | Map<Vibe, Affinity>, key: string | number) {
  return affinityOf((map as Map<string | number, Affinity>).get(key));
}

export { affinityOf, confidenceOf, decay, ratingScore };
export type { Affinity };
