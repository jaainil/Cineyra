import { GENRE_BY_ID } from '@/constants/genres';
import { INDUSTRY_BY_KEY } from '@/constants/industries';
import { languageLabel } from '@/constants/taste';
import { VIBES, readVibes, type Vibe } from '@/lib/vibes';
import type { CommunityMood, FeedbackAction } from '@/server/recommendation-types';
import type {
  MovieSummary,
  TasteDna,
  TasteDnaBar,
  TasteProfile,
} from '@/types/movie';

const DAY_MS = 86_400_000;
const DECAY_DAYS = 180;
const K = 1.5;
export const POSITIVE_SEED_THRESHOLD = 0.15;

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
  behaviorCount: number;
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
    starterAt?: string;
    feedback?: { movieId: number; action: FeedbackAction; createdAt?: string }[];
    now?: number;
  } = {}
): ConsolidatedSignal[] {
  const now = options.now ?? Date.now();
  // Normalise against one rating per movie so a library rating and the matching
  // review do not count the same opinion twice.
  const ratingByMovie = new Map<number, RawSignal>();
  for (const signal of rawSignals) {
    if (signal.rating === null) continue;
    const previous = ratingByMovie.get(signal.movie_id);
    if (!previous || signal.at > previous.at ||
      (signal.at === previous.at && signal.source === 'review')) {
      ratingByMovie.set(signal.movie_id, signal);
    }
  }
  const ratings = [...ratingByMovie.values()].map((signal) => signal.rating!);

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
  const priorities = new Map<number, number>();

  for (const source of rawSignals) {
    const parsedAt = source.at ? new Date(source.at) : new Date(now);
    const at = Number.isFinite(parsedAt.getTime()) ? parsedAt : new Date(now);
    const ageDays = Math.max(0, (now - at.getTime()) / DAY_MS);
    let score = 0;
    let confidence = 0;
    let priority = 0;

    if (source.verdict === 'bakwaas') {
      score = VERDICT_SCORE.bakwaas;
      confidence = VERDICT_CONFIDENCE.bakwaas;
      priority = 5;
    } else if (source.favorite) {
      score = 1;
      confidence = 0.95;
      priority = 4;
    } else if (source.verdict && Object.hasOwn(VERDICT_SCORE, source.verdict)) {
      score = VERDICT_SCORE[source.verdict];
      confidence = VERDICT_CONFIDENCE[source.verdict];
      priority = 3;
    } else if (source.rating !== null && ratingByMovie.get(source.movie_id) === source) {
      const absolute = ratingScore(source.rating);
      // Personal rating habits can soften an opinion, never flip its sign.
      const relative = clamp((source.rating - mean) / Math.max(1.5, spread * 1.5), -1, 1);
      const direction = Math.sign(absolute);
      score = ratings.length >= 5
        ? direction * Math.max(Math.abs(absolute) * 0.5, Math.abs(absolute) * 0.75 + relative * direction * 0.25)
        : absolute;
      confidence = 0.65;
      priority = 2;
    } else if (source.source === 'like') {
      // Liking a review is a weak signal about its movie.
      score = 0.12;
      confidence = 0.3;
      priority = 1;
    }

    const current = merged.get(source.movie_id);
    if (!current) {
      priorities.set(source.movie_id, priority);
      merged.set(source.movie_id, {
        movieId: source.movie_id,
        score,
        confidence,
        ageDays,
        at: at.toISOString(),
        rating: ratingByMovie.get(source.movie_id)?.rating ?? null,
        favorite: source.favorite,
        status: source.status,
        verdict: source.verdict,
        vibes: readVibes(source.vibes),
        genreRatings: readGenreRatings(source.genre_ratings),
        sources: [source.source],
      });
      continue;
    }

    current.favorite ||= source.favorite;
    current.status ||= source.status;
    current.verdict ||= source.verdict;
    if (!current.vibes.length) current.vibes = readVibes(source.vibes);
    if (!Object.keys(current.genreRatings).length) {
      current.genreRatings = readGenreRatings(source.genre_ratings);
    }
    if (!current.sources.includes(source.source)) current.sources.push(source.source);
    const currentPriority = priorities.get(source.movie_id) ?? 0;
    if (priority > currentPriority || (priority === currentPriority && at.toISOString() > current.at)) {
      current.score = score;
      current.confidence = confidence;
      current.ageDays = ageDays;
      current.at = at.toISOString();
      priorities.set(source.movie_id, priority);
    }
  }

  const parsedStarterAt = Date.parse(options.starterAt ?? '');
  const starterTime = Number.isFinite(parsedStarterAt) ? parsedStarterAt : now - 90 * DAY_MS;
  const starterAt = new Date(starterTime).toISOString();
  const starterAge = Math.max(0, (now - starterTime) / DAY_MS);
  for (const movieId of new Set(options.starterMovieIds)) {
    const current = merged.get(movieId);
    if (current) {
      if ((priorities.get(movieId) ?? 0) < 2) {
        current.score = 0.9;
        current.confidence = 0.5;
        current.ageDays = starterAge;
        current.at = starterAt;
      }
      if (!current.sources.includes('starter')) current.sources.push('starter');
    } else {
      merged.set(movieId, {
        movieId,
        score: 0.9,
        confidence: 0.5,
        ageDays: starterAge,
        at: starterAt,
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

  const feedbackMovies = new Set<number>();
  const latestFirst = [...(options.feedback ?? [])].sort((a, b) =>
    (b.createdAt ?? '').localeCompare(a.createdAt ?? '')
  );
  for (const item of latestFirst) {
    if (item.action === 'already_watched') continue;
    if (feedbackMovies.has(item.movieId)) continue;
    feedbackMovies.add(item.movieId);
    const parsedAt = Date.parse(item.createdAt ?? '');
    const feedbackTime = Number.isFinite(parsedAt) ? parsedAt : now;
    const current = merged.get(item.movieId) ?? {
      movieId: item.movieId,
      score: 0,
      confidence: 0,
      ageDays: 0,
      at: new Date(feedbackTime).toISOString(),
      rating: null,
      favorite: false,
      status: null,
      verdict: null,
      vibes: [],
      genreRatings: {},
      sources: [],
    };
    // A newer explicit review or favorite is the better satisfaction signal.
    if ((priorities.get(item.movieId) ?? 0) < 2 || feedbackTime >= Date.parse(current.at)) {
      current.score = item.action === 'more_like_this' ? 0.8 : item.action === 'not_interested' ? -1 : -0.65;
      current.confidence = item.action === 'not_interested' ? 0.95 : 0.7;
      current.ageDays = Math.max(0, (now - feedbackTime) / DAY_MS);
      current.at = new Date(feedbackTime).toISOString();
    }
    if (!current.sources.includes('feedback')) current.sources.push('feedback');
    merged.set(item.movieId, current);
  }

  return [...merged.values()]
    .filter((signal) => signal.score !== 0 || Object.keys(signal.genreRatings).length > 0)
    .sort((a, b) =>
      Math.abs(b.score) * b.confidence * decay(b.ageDays) -
      Math.abs(a.score) * a.confidence * decay(a.ageDays) || a.movieId - b.movieId
    );
}

function add<Key extends string>(map: Map<Key, Affinity>, key: Key, value: number, weight: number) {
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
  return clamp(0.5 + (entry.sum / (entry.total + K)) / 2, 0, 1);
}

function confidenceOf(entry: Affinity | undefined) {
  if (!entry || entry.total <= 0) return 0;
  return clamp(entry.total / (entry.total + K), 0, 0.95);
}

function bars<Key extends string | number>(
  map: Map<Key, Affinity>,
  label: (key: Key) => string,
  options: { positive?: boolean; limit?: number } = {}
) {
  const { positive = true, limit = 6 } = options;
  return [...map.entries()]
    .map(([key, entry]): TasteDnaBar => ({
      key: String(key),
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

export const INDUSTRY_COUNTRIES: Record<string, string> = {
  bollywood: 'IN', hollywood: 'US', tollywood: 'IN', kollywood: 'IN',
  mollywood: 'IN', sandalwood: 'IN', bengali: 'IN|BD', marathi: 'IN',
  punjabi: 'IN|PK', korean: 'KR', japanese: 'JP',
};

export function matchingIndustries(movie: MovieSummary) {
  if (!movie.originCountry?.length) return [];
  return [...INDUSTRY_BY_KEY.values()].filter((industry) =>
    industry.language === movie.originalLanguage &&
    INDUSTRY_COUNTRIES[industry.key]?.split('|').some((country) => movie.originCountry?.includes(country))
  );
}

export function buildTasteProfile(input: {
  taste: TasteProfile | null;
  signals: ConsolidatedSignal[];
  seeds: { movie: MovieSummary; signal: ConsolidatedSignal }[];
  communityVibes?: Map<number, CommunityMood>;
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
    add(industryMap, key, 0.55, 0.3);
  }
  for (const code of taste?.languages ?? []) {
    add(languageMap, code, 0.55, 0.3);
  }
  for (const mood of taste?.moods ?? []) {
    add(emotionMap, mood, 0.55, 0.3);
  }

  const seedMovies = new Map(input.seeds.map(({ movie }) => [movie.id, movie]));
  let behaviorCount = 0;
  for (const signal of input.signals) {
    if (signal.rating !== null || signal.verdict || signal.favorite || signal.sources.includes('feedback')) {
      behaviorCount += 1;
    }
    const weight = signal.confidence * decay(signal.ageDays);
    const ratedGenres = new Set<number>();
    for (const [name, value] of Object.entries(signal.genreRatings)) {
      const genre = GENRE_ID_BY_NAME.get(name.trim().toLowerCase());
      if (!genre || ratedGenres.has(genre.id)) continue;
      ratedGenres.add(genre.id);
      const genreValue = clamp((value - 5.5) / 4.5, -1, 1);
      const combined = signal.score * 0.35 + genreValue * 0.65;
      if (combined >= 0) addGenre(genreMap, genre.id, combined, weight * 0.6);
      else addGenre(negativeGenreMap, genre.id, combined, weight * 0.6);
    }
    const liked = signal.score > POSITIVE_SEED_THRESHOLD;
    // A description of a disliked film is not evidence against its moods.
    if (liked) {
      for (const vibe of new Set(signal.vibes)) {
        add(emotionMap, vibe, signal.score, weight * 0.8);
      }
    }
    const movie = seedMovies.get(signal.movieId);
    if (!movie) continue;
    for (const genre of movie.genreIds) {
      if (ratedGenres.has(genre)) continue;
      if (signal.score >= 0) {
        addGenre(genreMap, genre, signal.score, weight * 0.7);
      } else {
        addGenre(negativeGenreMap, genre, signal.score, weight * 0.7);
      }
    }
    const industries = matchingIndustries(movie);
    for (const industry of industries) {
      add(industryMap, industry.key, signal.score, weight * 0.6);
    }
    add(languageMap, movie.originalLanguage, signal.score, weight * 0.6);

    // Community mood of a loved film is a useful proxy when the viewer did
    // not tag vibes themselves. We never infer aversion from a disliked film.
    if (liked && !signal.vibes.length) {
      const community = input.communityVibes?.get(movie.id);
      if (community) {
        for (const vibe of VIBES) {
          const count = community.counts.get(vibe) ?? 0;
          add(emotionMap, vibe, signal.score, weight * count / (community.reviewerCount + 8) * 0.65);
        }
      }
    }
  }

  const dna: TasteDna = {
    genres: bars(genreMap, (key) =>
      GENRE_BY_ID.get(key)?.name ?? String(key)
    ),
    emotions: bars(emotionMap, (key) => key),
    industries: bars(industryMap, (key) => INDUSTRY_BY_KEY.get(key)?.label ?? key),
    languages: bars(languageMap, languageLabel),
    negativeGenres: bars(negativeGenreMap, (key) =>
      GENRE_BY_ID.get(key)?.name ?? String(key),
      { positive: false, limit: 4 }
    ),
    sampleSize: input.signals.length,
    confidence: clamp(input.signals.length / (input.signals.length + 8), 0, 0.95),
    updatedAt: input.signals.reduce((latest, signal) =>
      signal.at > latest ? signal.at : latest, input.updatedAt ?? ''
    ) || new Date().toISOString(),
  };

  return {
    dna,
    genres: genreMap,
    emotions: emotionMap,
    industries: industryMap,
    languages: languageMap,
    negativeGenres: negativeGenreMap,
    sampleSize: input.signals.length,
    behaviorCount,
    confidence: dna.confidence,
    seeds: input.seeds,
  };
}

/** 0..1 affinity. Neutral is 0.5; absent keys are neutral. */
export function affinity<Key extends string | number>(map: Map<Key, Affinity>, key: NoInfer<Key>) {
  return affinityOf(map.get(key));
}

export { affinityOf, confidenceOf, decay, ratingScore };
export type { Affinity };
