/** Cineyra Taste Engine: shared candidate retrieval, Taste DNA and contextual ranking. */
import { DEFAULT_COUNTRY_CODE } from '@/constants/countries';
import { GENRE_BY_ID } from '@/constants/genres';
import { INDUSTRY_BY_KEY } from '@/constants/industries';
import { COMPANY_GENRES, MOOD_GENRES } from '@/constants/taste';
import { offlineMovies } from '@/lib/offline';
import { VIBES, type Vibe } from '@/lib/vibes';
import { cosine, embedMovie, embedText, tasteText, weightedAverageVectors } from '@/server/embeddings';
import {
  getCommunityGenreCraft,
  getCommunityVibes,
  getRecommendationExclusions,
  getRecommendationInputs,
  type WatchlistSeed,
} from '@/server/recommendation-data';
import { MODEL_VERSION } from '@/server/recommendation-types';
import {
  affinity,
  buildTasteProfile,
  consolidateSignals,
  decay,
  type ConsolidatedSignal,
  type TasteDnaProfile,
} from '@/server/taste-dna';
import {
  discoverMoviePool,
  getMovieRecommendationPool,
  getMovieSummary,
  getTrendingMoviePool,
} from '@/server/tmdb';
import type {
  ContextualRecommendation,
  MovieSummary,
  RecommendationContext,
  RecommendationFeed,
  RecommendationMovie,
  RecommendationRail,
  TasteProfile,
} from '@/types/movie';

type Candidate = {
  movie: MovieSummary;
  industryKey: string | null;
  directorName: string | null;
  seedTitle: string | null;
  seedAffinity: number;
  poolStrength: number;
  sources: Set<string>;
};

type Seed = { movie: MovieSummary; signal: ConsolidatedSignal; vector: number[] };

type Parts = {
  explicitGenre: number;
  learnedGenre: number;
  industry: number;
  language: number;
  director: number;
  seed: number;
  content: number;
  recent: number;
  emotion: number;
  moodGenre: number;
  craft: number;
  quality: number;
  popularity: number;
  novelty: number;
  dislike: number;
  negative: number;
  pool: number;
  contextMood: number;
  company: number;
};

type Scored = {
  candidate: Candidate;
  movie: RecommendationMovie;
  score: number;
  parts: Parts;
};

const INDUSTRY_COUNTRIES: Record<string, string> = {
  bollywood: 'IN', hollywood: 'US', tollywood: 'IN', kollywood: 'IN',
  mollywood: 'IN', sandalwood: 'IN', bengali: 'IN|BD', marathi: 'IN',
  punjabi: 'IN|PK', korean: 'KR', japanese: 'JP',
};

const GENRE_ID_BY_NAME = new Map(
  [...GENRE_BY_ID.values()].map((genre) => [genre.name.toLowerCase(), genre.id])
);

const WEIGHTS = {
  explicitGenre: 0.05,
  learnedGenre: 0.12,
  industry: 0.07,
  language: 0.06,
  director: 0.1,
  seed: 0.1,
  content: 0.12,
  recent: 0.06,
  emotion: 0.11,
  moodGenre: 0.04,
  craft: 0.05,
  quality: 0.1,
  popularity: 0.02,
  pool: 0.04,
  dislike: 0.18,
  negative: 0.14,
  explorationBase: 0.02,
  explorationScale: 0.07,
} as const;



function clamp01(value: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

function requestId() {
  return `rec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function asRecommendation(movie: MovieSummary, reason?: string): RecommendationMovie {
  return reason ? { ...movie, reason } : movie;
}

/**
 * Kept for the write routes, which call it after profile-changing activity.
 * The lineup is intentionally not cached in server memory: Expo Router serves
 * each API route from its own module instance, so an in-memory invalidation
 * cannot reach the recommendations route. Candidate pools still have a shared
 * one-hour cache; the client stages the assembled lineup for 30 minutes.
 */
export function invalidateRecommendations(_userId: string) {
  // No shared server cache to clear.
}

export function getPersonalizedRecommendations(userId: string): Promise<RecommendationFeed> {
  return buildRecommendations(userId);
}

async function loadSeeds(signals: ConsolidatedSignal[], limit: number): Promise<Seed[]> {
  const strongest = signals.slice(0, limit);
  const seeds = await Promise.all(strongest.map(async (signal) => {
    // The bundled catalog avoids a per-title request when the film is already known.
    const local = offlineMovies.find((item) => item.id === signal.movieId);
    const movie = local ?? await getMovieSummary(signal.movieId).catch(() => undefined);
    return movie ? { movie, signal, vector: embedMovie(movie) } : null;
  }));
  return seeds.filter((seed): seed is Seed => seed !== null);
}

function vibeVector(labels: Map<string, number> | undefined) {
  if (!labels?.size) return [];
  const raw = VIBES.map((vibe) => labels.get(vibe) ?? 0);
  const total = raw.reduce((sum, value) => sum + value, 0);
  if (!total) return [];
  // A small uniform prior keeps a single tagged review from looking absolute.
  const prior = 0.5;
  const denominator = total + prior * VIBES.length;
  return raw.map((value) => (value + prior) / denominator);
}

function topMatchingVibes(profile: TasteDnaProfile, labels: Map<string, number> | undefined) {
  if (!labels) return [] as Vibe[];
  return VIBES
    .map((vibe) => ({
      vibe,
      score: (labels.get(vibe) ?? 0) * affinity(profile.emotions, vibe),
    }))
    .filter((item) => item.score > 0 && affinity(profile.emotions, item.vibe) > 0.55)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((item) => item.vibe);
}

function roleGenres(language: string) {
  return [...INDUSTRY_BY_KEY.values()].filter((industry) => industry.language === language);
}

function genreOverlap(genreIds: number[], genres: Set<number>) {
  if (!genreIds.length || !genres.size) return 0;
  return genreIds.filter((id) => genres.has(id)).length / genreIds.length;
}

function runtimeParams(context?: RecommendationContext) {
  if (!context?.maxRuntime) return {};
  const runtime = context.maxRuntime;
  if (runtime <= 90) return { 'with_runtime.lte': 90 };
  if (runtime <= 120) return { 'with_runtime.gte': 90, 'with_runtime.lte': 120 };
  return { 'with_runtime.gte': 120 };
}

function buildReason(
  scored: Pick<Scored, 'candidate' | 'parts'>,
  profile: TasteDnaProfile,
  labels?: Map<string, number>,
  context?: RecommendationContext
) {
  const { candidate, parts } = scored;
  const movie = candidate.movie;
  const options: { weight: number; text: string }[] = [];

  if (context?.moods.length) {
    options.push({
      weight: 0.6 + parts.contextMood,
      text: `Matches your ${context.moods.slice(0, 2).join(' + ').toLowerCase()} mood`,
    });
  }
  if (candidate.directorName) {
    options.push({ weight: 0.92, text: `Directed by ${candidate.directorName}` });
  }
  if (candidate.seedTitle && parts.seed > 0.05) {
    options.push({ weight: 0.88, text: `Because you loved ${candidate.seedTitle}` });
  }
  const matchedVibes = topMatchingVibes(profile, labels);
  if (parts.emotion > 0.5 && matchedVibes.length) {
    options.push({
      weight: 0.8,
      text: `Matches your love of ${matchedVibes.join(' and ').toLowerCase()} films`,
    });
  }
  const learnedGenre = movie.genreIds
    .map((id) => ({ id, value: affinity(profile.genres, id) }))
    .sort((a, b) => b.value - a.value)[0];
  if (parts.learnedGenre > 0.45 && learnedGenre) {
    options.push({
      weight: 0.74,
      text: `More ${GENRE_BY_ID.get(learnedGenre.id)?.name ?? 'films'} for you`,
    });
  }
  const movieIndustries = roleGenres(movie.originalLanguage);
  if (parts.industry > 0.5 && movieIndustries[0]) {
    options.push({
      weight: 0.68,
      text: `${movieIndustries[0].label} cinema, tuned to your taste`,
    });
  }
  if (parts.craft > 0.62) {
    options.push({ weight: 0.62, text: 'Its genre craft matches what you reward' });
  }
  if (profile.sampleSize >= 3 && parts.quality > 0.72 && movie.voteCount < 7000) {
    options.push({ weight: 0.52, text: 'A hidden gem that fits your taste' });
  }
  if (profile.sampleSize >= 3 && parts.novelty > 0.65) {
    options.push({ weight: 0.38, text: 'A step beyond your usual comfort zone' });
  }
  options.push({ weight: 0.1, text: 'Picked for you' });
  return options.sort((a, b) => b.weight - a.weight)[0].text;
}

function scoreCandidates(input: {
  candidates: Candidate[];
  profile: TasteDnaProfile;
  taste: TasteProfile | null;
  liked: Seed[];
  disliked: Seed[];
  communityVibes: Map<number, Map<string, number>>;
  genreCraft: Map<number, Map<string, { score: number; count: number }>>;
  context?: RecommendationContext;
}) {
  const { candidates, profile, taste, liked, disliked, communityVibes, genreCraft, context } = input;
  const explicitGenres = new Set(taste?.genres.map((genre) => genre.id) ?? []);
  const activeMoods = [...new Set([
    ...(taste?.moods ?? []),
    ...profile.dna.emotions.slice(0, 3).map((bar) => bar.key),
  ])] as Vibe[];
  const moodGenres = new Set(activeMoods.flatMap((mood) => MOOD_GENRES[mood] ?? []));
  const contextMoodGenres = new Set(
    (context?.moods ?? []).flatMap((mood) => MOOD_GENRES[mood as Vibe] ?? [])
  );
  const companyGenres = new Set(
    context?.company ? COMPANY_GENRES[context.company] : []
  );
  const userEmotionVector = VIBES.map((vibe) => (affinity(profile.emotions, vibe) - 0.5) * 2);
  const contextMoodVector = VIBES.map((vibe) => (context?.moods.includes(vibe) ? 1 : 0));
  const explicitVector = embedText([
    taste ? tasteText(taste) : '',
    ...profile.dna.emotions.slice(0, 4).map((bar) => bar.label),
  ].join(' '));

  const laneInterests = new Map<string, Seed[]>();
  for (const seed of liked) {
    const lane = `${seed.movie.originalLanguage}:${seed.movie.genreIds[0] ?? 0}`;
    const group = laneInterests.get(lane) ?? [];
    group.push(seed);
    laneInterests.set(lane, group);
  }
  const profileVectors = [...laneInterests.values()].flatMap((group) => {
    const weights = group.map((seed) => Math.abs(seed.signal.score) * seed.signal.confidence);
    const vector = weightedAverageVectors(group.map((seed, index) => ({
      vector: seed.vector,
      weight: weights[index],
    })));
    return vector ? [{ vector, strength: Math.min(1, weights.reduce((sum, value) => sum + value, 0)) }] : [];
  });
  const recentVector = weightedAverageVectors(liked.map((seed) => ({
    vector: seed.vector,
    weight: decay(seed.signal.ageDays),
  })));
  const recentStrength = Math.min(1, liked.reduce((sum, seed) => sum + decay(seed.signal.ageDays), 0));
  const maxInterest = Math.max(0.001, ...liked.map((seed) =>
    Math.abs(seed.signal.score) * seed.signal.confidence
  ));
  const maxPopularity = Math.max(1, ...candidates.map(({ movie }) => movie.popularity));

  const raw = candidates.map((candidate) => {
    const { movie } = candidate;
    const vector = embedMovie(movie);
    const contentRaw = Math.max(
      0,
      cosine(vector, explicitVector) * 0.55,
      ...profileVectors.map((interest) => cosine(vector, interest.vector) * interest.strength)
    );
    const dislikeRaw = Math.max(0, ...disliked.map((seed) =>
      cosine(vector, seed.vector) * Math.min(1, Math.abs(seed.signal.score) * seed.signal.confidence)
    ));
    const recentRaw = recentVector ? Math.max(0, cosine(vector, recentVector)) * recentStrength : 0;
    const labels = communityVibes.get(movie.id);
    const labelsVector = vibeVector(labels);
    const semanticMood = labelsVector.length
      ? Math.max(0, cosine(userEmotionVector, labelsVector))
      : 0;
    const moodGenre = genreOverlap(movie.genreIds, moodGenres);
    const emotionRaw = Math.max(semanticMood, moodGenre * 0.82);
    const contextMood = context?.moods.length
      ? Math.max(
          labelsVector.length ? Math.max(0, cosine(contextMoodVector, labelsVector)) : 0,
          genreOverlap(movie.genreIds, contextMoodGenres) * 0.9
        )
      : 0;
    const company = genreOverlap(movie.genreIds, companyGenres);
    const learnedGenre = Math.max(0, ...movie.genreIds.map((id) =>
      (affinity(profile.genres, id) - 0.5) * 2
    ));
    const negative = Math.max(0, ...movie.genreIds.map((id) =>
      (0.5 - affinity(profile.negativeGenres, id)) * 2
    ));
    const movieIndustries = roleGenres(movie.originalLanguage);
    const industryAffinity = Math.max(0, ...movieIndustries.map((industry) =>
      (affinity(profile.industries, industry.key) - 0.5) * 2
    ));
    const languageAffinity = Math.max(0,
      (affinity(profile.languages, movie.originalLanguage) - 0.5) * 2
    );
    const quality =
      (movie.voteAverage * movie.voteCount + 6.5 * 100) / (movie.voteCount + 100) / 10 *
      Math.min(1, 0.6 + movie.voteCount / 5000);
    const craft = genreCraft.get(movie.id);
    let craftScore = 0;
    if (craft) {
      for (const [name, stat] of craft) {
        const id = GENRE_ID_BY_NAME.get(name.toLowerCase());
        if (!id) continue;
        if (!explicitGenres.has(id) && affinity(profile.genres, id) < 0.55) continue;
        const smoothed = ((stat.score * stat.count) + (6.5 * 20)) / (stat.count + 20) / 10;
        craftScore = Math.max(craftScore, clamp01(smoothed));
      }
    }
    const popularity = movie.popularity / maxPopularity;
    const unfamiliar = languageAffinity < 0.3 && industryAffinity < 0.3 ? 1 : 0;
    const novelty = clamp01((1 - popularity) * 0.7 + unfamiliar * 0.3);
    const explicitGenre = genreOverlap(movie.genreIds, explicitGenres);
    return {
      candidate,
      raw: {
        explicitGenre,
        learnedGenre,
        industry: movieIndustries.length
          ? Math.max(industryAffinity, candidate.industryKey && taste?.industries.includes(candidate.industryKey) ? 1 : 0)
          : candidate.industryKey ? 1 : 0,
        language: languageAffinity,
        director: candidate.directorName ? 1 : 0,
        seed: candidate.seedAffinity / maxInterest,
        contentRaw,
        recentRaw,
        emotionRaw,
        moodGenre,
        craft: craftScore,
        quality,
        popularity,
        novelty,
        dislikeRaw,
        negative,
        pool: candidate.poolStrength,
        contextMood,
        company,
      },
    };
  });

  const maxContent = Math.max(0.0001, ...raw.map(({ raw: values }) => values.contentRaw));
  const maxRecent = Math.max(0.0001, ...raw.map(({ raw: values }) => values.recentRaw));
  const maxDislike = Math.max(0.0001, ...raw.map(({ raw: values }) => values.dislikeRaw));
  const discovery = (taste?.discoveryLevel ?? 25) / 100;
  const exploration = WEIGHTS.explorationBase + discovery * WEIGHTS.explorationScale;
  const explorationScale = 0.04 + (context?.exploration ?? taste?.discoveryLevel ?? 25) / 100 * 0.12;

  return raw.map(({ candidate, raw: values }): Scored => {
    const parts: Parts = {
      explicitGenre: values.explicitGenre,
      learnedGenre: values.learnedGenre,
      industry: values.industry,
      language: values.language,
      director: values.director,
      seed: values.seed,
      content: values.contentRaw / maxContent,
      recent: values.recentRaw / maxRecent,
      emotion: values.emotionRaw,
      moodGenre: values.moodGenre,
      craft: values.craft,
      quality: values.quality,
      popularity: values.popularity,
      novelty: values.novelty,
      dislike: values.dislikeRaw / maxDislike,
      negative: values.negative,
      pool: values.pool,
      contextMood: values.contextMood,
      company: values.company,
    };

    const base =
      parts.explicitGenre * WEIGHTS.explicitGenre +
      parts.learnedGenre * WEIGHTS.learnedGenre +
      parts.industry * WEIGHTS.industry +
      parts.language * WEIGHTS.language +
      parts.director * WEIGHTS.director +
      parts.seed * WEIGHTS.seed +
      parts.content * WEIGHTS.content +
      parts.recent * WEIGHTS.recent +
      parts.emotion * WEIGHTS.emotion +
      parts.moodGenre * WEIGHTS.moodGenre +
      parts.craft * WEIGHTS.craft +
      parts.quality * WEIGHTS.quality +
      parts.popularity * WEIGHTS.popularity +
      parts.novelty * exploration +
      parts.pool * WEIGHTS.pool -
      parts.dislike * WEIGHTS.dislike -
      parts.negative * WEIGHTS.negative;

    const contextScore = context
      ? parts.learnedGenre * 0.14 +
        parts.industry * 0.06 +
        parts.language * 0.05 +
        parts.director * 0.06 +
        parts.seed * 0.08 +
        parts.content * 0.1 +
        parts.emotion * 0.06 +
        parts.contextMood * 0.28 +
        parts.company * 0.08 +
        parts.craft * 0.03 +
        parts.quality * 0.08 +
        parts.popularity * 0.02 +
        parts.novelty * explorationScale +
        parts.pool * 0.03 -
        parts.dislike * 0.16 -
        parts.negative * 0.12
      : base;

    const score = context ? contextScore : base;
    return {
      candidate,
      score,
      parts,
      movie: asRecommendation(
        candidate.movie,
        buildReason({ candidate, parts }, profile, communityVibes.get(candidate.movie.id), context)
      ),
    };
  }).sort((a, b) => b.score - a.score || a.movie.id - b.movie.id);
}

function selectDiverse(items: Scored[], limit: number) {
  const selected = new Set<Scored>();
  const languages = new Map<string, number>();
  const genres = new Map<number, number>();
  const take = Math.ceil(limit / 3);
  for (const item of items) {
    if (selected.size >= limit) break;
    const { genreIds, originalLanguage } = item.movie;
    const genre = genreIds[0] ?? 0;
    const languageCount = languages.get(originalLanguage) ?? 0;
    const genreCount = genres.get(genre) ?? 0;
    if (languageCount >= take || genreCount >= take) continue;
    selected.add(item);
    languages.set(originalLanguage, languageCount + 1);
    genres.set(genre, genreCount + 1);
  }
  for (const item of items) {
    if (selected.size >= limit) break;
    selected.add(item);
  }
  return [...selected];
}

function watchlistMovie(seed: WatchlistSeed): MovieSummary {
  return {
    id: seed.movieId,
    mediaType: 'movie',
    title: seed.title,
    overview: '',
    posterPath: seed.posterPath,
    backdropPath: null,
    releaseDate: seed.releaseDate,
    voteAverage: 0,
    voteCount: 0,
    genreIds: [],
    originalLanguage: '',
    popularity: 0,
  };
}

async function buildCandidates(input: {
  taste: TasteProfile | null;
  profilePromise: Promise<TasteDnaProfile>;
  likedPromise: Promise<Seed[]>;
  country: string;
  context?: RecommendationContext;
}) {
  const { taste, country, context, profilePromise, likedPromise } = input;
  const candidates = new Map<number, Candidate>();
  let poolDeadlinePassed = false;
  const excludedIds = new Set<number>();
  const runtime = runtimeParams(context);

  function addPool(
    movies: MovieSummary[],
    options: {
      industryKey?: string;
      directorName?: string;
      seedTitle?: string;
      seedWeight?: number;
      strength?: number;
      source: string;
    }
  ) {
    const { industryKey, directorName, seedTitle, seedWeight = 0, strength = 1, source } = options;
    if (poolDeadlinePassed) return;
    for (const movie of movies) {
      if (!Number.isInteger(movie.id) || !movie.posterPath || excludedIds.has(movie.id)) continue;
      if (movie.voteCount < 60 && !seedWeight) continue;
      const candidate = candidates.get(movie.id) ?? {
        movie,
        industryKey: null,
        directorName: null,
        seedTitle: null,
        seedAffinity: 0,
        poolStrength: 0,
        sources: new Set<string>(),
      };
      if (industryKey) candidate.industryKey = industryKey;
      if (directorName) candidate.directorName = directorName;
      if (seedTitle && seedWeight > candidate.seedAffinity) {
        candidate.seedTitle = seedTitle;
        candidate.seedAffinity = seedWeight;
      }
      candidate.poolStrength = Math.max(candidate.poolStrength, strength);
      candidate.sources.add(source);
      candidates.set(movie.id, candidate);
    }
  }

  const genrePool = (genre: number, voteCount: number, strength: number, source: string) =>
    discoverMoviePool({
      with_genres: genre,
      sort_by: 'vote_average.desc',
      'vote_count.gte': voteCount,
      ...runtime,
    }, 1, country).then((movies) => addPool(movies, { strength, source }));

  const industryPool = (key: string) => {
    const language = INDUSTRY_BY_KEY.get(key)?.language;
    if (!language) return Promise.resolve();
    return discoverMoviePool({
      with_original_language: language,
      with_origin_country: INDUSTRY_COUNTRIES[key],
      sort_by: 'vote_average.desc',
      'vote_count.gte': 200,
      ...runtime,
    }, 1, country).then((movies) =>
      addPool(movies, { industryKey: key, strength: 0.6, source: 'industry' })
    );
  };

  const languagePool = (language: string, genre?: number) =>
    discoverMoviePool({
      with_original_language: language,
      ...(genre ? { with_genres: genre } : {}),
      sort_by: 'vote_average.desc',
      'vote_count.gte': 120,
      ...runtime,
    }, 1, country).then((movies) => addPool(movies, { strength: 0.42, source: 'language' }));

  // Phase 1: pools that need only the saved taste profile / request context.
  // These now run CONCURRENTLY with seed loading (previously the whole build
  // waited for seeds, then for pools — up to ~16s of sequential TMDB time).
  const tasks: Promise<void>[] = [
    discoverMoviePool({ sort_by: 'vote_average.desc', 'vote_count.gte': 800, ...runtime }, 1, country)
      .then((movies) => addPool(movies, { strength: 0.38, source: 'quality' })),
  ];
  if (!context?.maxRuntime) {
    tasks.push(getTrendingMoviePool().then((movies) =>
      addPool(movies, { strength: 0.3, source: 'trending' })
    ));
    // A controlled exploration pool, deliberately behind the main shelves.
    tasks.push(discoverMoviePool({
      sort_by: 'vote_average.desc',
      'vote_count.gte': 100,
    }, 2, country).then((movies) => addPool(movies, { strength: 0.18, source: 'exploration' })));
  }

  const tasteGenres = [...new Set((taste?.genres ?? []).map((genre) => genre.id))]
    .filter((id) => Number.isInteger(id));
  for (const genre of tasteGenres.slice(0, 5)) {
    tasks.push(genrePool(genre, 250, 0.45, 'explicit-genre'));
  }

  const tasteIndustries = [...new Set(taste?.industries ?? [])];
  for (const key of tasteIndustries.slice(0, 4)) {
    tasks.push(industryPool(key));
  }

  const tasteLanguages = [...new Set(taste?.languages ?? [])];
  for (const language of tasteLanguages.slice(0, 4)) {
    tasks.push(languagePool(language, tasteGenres[0]));
  }

  for (const director of (taste?.directors ?? []).slice(0, 3)) {
    tasks.push(discoverMoviePool({
      with_crew: director.id,
      sort_by: 'popularity.desc',
      'vote_count.gte': 10,
      ...runtime,
    }, 1, country).then((movies) =>
      addPool(movies, { directorName: director.name, strength: 0.7, source: 'director' })
    ));
  }

  const immediateMoodGenres = new Set<number>();
  const immediateMoods = [...new Set([...(taste?.moods ?? []), ...(context?.moods ?? [])])] as Vibe[];
  for (const genre of immediateMoods.flatMap((mood) => MOOD_GENRES[mood] ?? [])) {
    immediateMoodGenres.add(genre);
  }
  for (const genre of [...immediateMoodGenres].slice(0, 5)) {
    tasks.push(genrePool(genre, 150, 0.5, 'mood'));
  }

  if (context?.company && COMPANY_GENRES[context.company].length) {
    const genres = COMPANY_GENRES[context.company].slice(0, 4);
    tasks.push(discoverMoviePool({
      with_genres: genres.join('|'),
      sort_by: 'vote_average.desc',
      'vote_count.gte': 150,
      ...runtime,
    }, 1, country).then((movies) => addPool(movies, { strength: 0.52, source: 'company' })));
  }

  // Phase 2: pools that need the computed Taste DNA profile and/or the loaded
  // seeds. Starts as soon as both resolve, overlapping phase 1.
  const dependent = (async () => {
    const [profile, liked] = await Promise.all([profilePromise, likedPromise]);
    for (const seed of liked) excludedIds.add(seed.movie.id);
    const extra: Promise<void>[] = [];

    const dnaGenres = profile.dna.genres
      .filter((bar) => bar.affinity > 0.6)
      .map((bar) => Number(bar.key))
      .filter((id) => Number.isInteger(id) && !tasteGenres.includes(id));
    for (const genre of dnaGenres.slice(0, Math.max(0, 5 - tasteGenres.length))) {
      extra.push(genrePool(genre, 250, 0.45, 'explicit-genre'));
    }

    const dnaIndustries = profile.dna.industries
      .filter((bar) => bar.affinity > 0.6)
      .map((bar) => bar.key)
      .filter((key) => !tasteIndustries.includes(key));
    for (const key of dnaIndustries.slice(0, Math.max(0, 4 - tasteIndustries.length))) {
      extra.push(industryPool(key));
    }

    const dnaLanguages = profile.dna.languages
      .filter((bar) => bar.affinity > 0.6)
      .map((bar) => bar.key)
      .filter((key) => !tasteLanguages.includes(key));
    for (const language of dnaLanguages.slice(0, Math.max(0, 4 - tasteLanguages.length))) {
      extra.push(languagePool(language, tasteGenres[0]));
    }

    const dnaMoods = profile.dna.emotions
      .filter((bar) => bar.affinity > 0.6)
      .map((bar) => bar.key) as Vibe[];
    const dnaMoodGenres = [...new Set([
      ...immediateMoods.flatMap((mood) => MOOD_GENRES[mood] ?? []),
      ...dnaMoods.flatMap((mood) => MOOD_GENRES[mood] ?? []),
    ])].filter((genre) => !immediateMoodGenres.has(genre));
    for (const genre of dnaMoodGenres.slice(0, Math.max(0, 5 - immediateMoodGenres.size))) {
      extra.push(genrePool(genre, 150, 0.5, 'mood'));
    }

    if (!context?.maxRuntime) {
      for (const seed of liked.slice(0, 3)) {
        extra.push(getMovieRecommendationPool(seed.movie.id).then((movies) =>
          addPool(movies, {
            seedTitle: seed.movie.title,
            seedWeight: Math.abs(seed.signal.score) * seed.signal.confidence,
            strength: 0.65,
            source: 'seed-similar',
          })
        ));
      }
    }

    await Promise.allSettled(extra);
  })();
  tasks.push(dependent);

  // Bound the fan-out: pools that miss the deadline are dropped instead of
  // holding the whole lineup hostage to the slowest TMDB call.
  await Promise.race([
    Promise.allSettled(tasks),
    new Promise((resolve) => setTimeout(() => {
      poolDeadlinePassed = true;
      resolve(undefined);
    }, 10_000)),
  ]);
  // The offline catalog has no runtime metadata, so it cannot satisfy a hard
  // runtime constraint.
  if (!context?.maxRuntime) addPool(offlineMovies, { strength: 0.45, source: 'catalog' });
  // Prune the user's own seed titles if they slipped in via phase-1 pools
  // before the seed list resolved (the exclusions query filters the rest).
  const liked = await Promise.race([
    likedPromise.catch(() => [] as Seed[]),
    new Promise<Seed[]>((resolve) => setTimeout(() => resolve([]), 0)),
  ]);
  for (const seed of liked) candidates.delete(seed.movie.id);
  return candidates;
}

function assembleRails(input: {
  selected: Scored[];
  rest: Scored[];
  profile: TasteDnaProfile;
  liked: Seed[];
  watchlist: WatchlistSeed[];
}) {
  const { selected, profile, liked, watchlist } = input;
  const hero = selected[0];
  if (!hero) return { hero: null, heroReason: undefined, rails: [] as RecommendationRail[], reserve: [] };
  const used = new Set<number>([hero.movie.id]);
  const rails: RecommendationRail[] = [];
  const pool = [...selected, ...input.rest.slice(0, 120)];

  function take(items: Scored[], limit: number, key: string, title: string, eyebrow: string) {
    const movies: RecommendationMovie[] = [];
    for (const item of items) {
      if (movies.length >= limit) break;
      if (used.has(item.movie.id)) continue;
      used.add(item.movie.id);
      movies.push(item.movie);
    }
    if (movies.length >= 4) rails.push({ key, title, eyebrow, movies });
  }

  take(selected.slice(1), 11, 'for-you', 'Picked for you', 'Based on your taste');

  const topSeed = liked[0];
  if (topSeed) {
    const because = selected
      .filter((item) => item.candidate.seedTitle === topSeed.movie.title)
      .sort((a, b) => b.score - a.score);
    take(because, 10, 'because-you-loved', `More like ${topSeed.movie.title}`, 'Because you loved it');
  }

  const moodBars = profile.dna.emotions.slice(0, 2);
  if (moodBars.length) {
    const moodItems = pool
      .filter((item) => item.parts.emotion > 0.5 || item.parts.moodGenre > 0.4)
      .sort((a, b) => b.parts.emotion - a.parts.emotion || b.score - a.score);
    take(moodItems, 10, 'matching-your-mood', 'Matching your mood',
      moodBars.map((bar) => bar.label).join(' · '));
  }

  const hidden = pool.filter((item) =>
    item.movie.voteCount > 0 && item.movie.voteCount < 9000 && item.parts.quality > 0.55
  ).sort((a, b) =>
    (b.parts.quality * 0.6 + b.parts.learnedGenre * 0.4) -
    (a.parts.quality * 0.6 + a.parts.learnedGenre * 0.4)
  );
  take(hidden, 10, 'hidden-gems', 'Hidden gems for you', 'Loved by few, made for you');

  if (watchlist.length) {
    const movies = watchlist
      .filter((seed) => !used.has(seed.movieId))
      .slice(0, 12)
      .map((seed) => asRecommendation(watchlistMovie(seed), 'Saved for later, ranked for tonight'));
    if (movies.length >= 4) {
      rails.push({ key: 'watchlist', title: 'From your watchlist', eyebrow: 'Saved, not forgotten', movies });
    }
  }

  const directors = pool
    .filter((item) => item.candidate.directorName)
    .sort((a, b) => b.score - a.score);
  if (directors.length) {
    take(directors, 10, 'directors-you-love', 'Directors you love',
      [...new Set(directors.map((item) => item.candidate.directorName))].slice(0, 2).join(' · ') ?? '');
  }

  const beyond = pool.filter((item) =>
    item.parts.explicitGenre < 0.25 && item.parts.industry < 0.55 &&
    item.parts.language < 0.55 && item.parts.content > 0.35
  ).sort((a, b) =>
    (b.parts.content + b.parts.novelty) - (a.parts.content + a.parts.novelty)
  );
  take(beyond, 10, 'beyond-comfort', 'Beyond your comfort zone', 'A controlled detour');

  const reserve = [...selected.slice(1), ...input.rest.slice(0, 60)]
    .filter((item) => !used.has(item.movie.id))
    .slice(0, 12)
    .map((item) => item.movie);

  return {
    hero: asRecommendation(hero.movie, hero.movie.reason),
    heroReason: hero.movie.reason,
    rails: rails.slice(0, 6),
    reserve,
  };
}

async function buildRecommendations(userId: string): Promise<RecommendationFeed> {
  const { taste, signals: rawSignals, starterMovieIds, feedback, watchlist } =
    await getRecommendationInputs(userId);
  const country = taste?.country ?? DEFAULT_COUNTRY_CODE;
  const empty: RecommendationFeed = {
    requestId: requestId(),
    modelVersion: MODEL_VERSION,
    personalized: false,
    hero: null,
    rails: [],
    taste,
    tasteDna: null,
  };

  const now = Date.now();
  const signals = consolidateSignals(rawSignals, { starterMovieIds, feedback, now });
  const positive = signals.filter((signal) => signal.score > 0.05);
  const negative = signals.filter((signal) => signal.score < -0.05);
  const tastePreferences = !!taste && (
    taste.genres.length > 0 ||
    taste.industries.length > 0 ||
    taste.languages.length > 0 ||
    taste.moods.length > 0 ||
    taste.directors.length > 0
  );
  if (!positive.length && !negative.length && !tastePreferences) return empty;

  // Seeds and profile resolve concurrently with the taste-only candidate
  // pools inside buildCandidates (previously fully sequential).
  const seedsPromise = loadSeeds([...positive.slice(0, 12), ...negative.slice(0, 4)], 16);
  const profilePromise = (async () => {
    const seeds = await seedsPromise;
    const likedSeeds = seeds.filter((seed) => seed.signal.score > 0.05);
    const seedVibes = await getCommunityVibes(likedSeeds.map((seed) => seed.movie.id)).catch(
      () => new Map<number, Map<string, number>>()
    );
    return {
      seeds,
      profile: buildTasteProfile({
        taste,
        signals,
        seeds: seeds.map(({ movie, signal }) => ({ movie, signal })),
        communityVibes: seedVibes,
        updatedAt: taste?.updatedAt,
      }),
    };
  })();
  const candidates = await buildCandidates({
    taste,
    profilePromise: profilePromise.then((result) => result.profile),
    likedPromise: profilePromise.then((result) =>
      result.seeds.filter((seed) => seed.signal.score > 0.05)
    ),
    country,
  });
  const { seeds, profile } = await profilePromise;
  const liked = seeds.filter((seed) => seed.signal.score > 0.05);
  const disliked = seeds.filter((seed) => seed.signal.score < -0.05);
  const candidateIds = [...candidates.keys()];
  const [excluded, communityVibes, genreCraft] = await Promise.all([
    getRecommendationExclusions(userId, candidateIds),
    getCommunityVibes(candidateIds).catch(() => new Map<number, Map<string, number>>()),
    getCommunityGenreCraft(candidateIds).catch(() => new Map()),
  ]);
  const filtered = [...candidates.values()].filter(({ movie }) => !excluded.has(movie.id));
  if (filtered.length < 4) return { ...empty, tasteDna: profile.dna };

  const scored = scoreCandidates({
    candidates: filtered,
    profile,
    taste,
    liked,
    disliked,
    communityVibes,
    genreCraft,
  });
  const selected = selectDiverse(scored, 16);
  const selectedIds = new Set(selected.map((item) => item.movie.id));
  const rest = scored.filter((item) => !selectedIds.has(item.movie.id));
  const assembled = assembleRails({ selected, rest, profile, liked, watchlist });
  if (!assembled.hero) return { ...empty, tasteDna: profile.dna };

  return {
    requestId: requestId(),
    modelVersion: MODEL_VERSION,
    personalized: true,
    hero: assembled.hero,
    heroReason: assembled.heroReason,
    rails: assembled.rails,
    reserve: assembled.reserve,
    taste,
    tasteDna: profile.dna,
  };
}

/** Mood / runtime / company / exploration discovery. Uses no generative AI. */
export async function getContextualRecommendations(
  userId: string,
  context: RecommendationContext
): Promise<ContextualRecommendation> {
  const { taste, signals: rawSignals, starterMovieIds, feedback } = await getRecommendationInputs(userId);
  const country = taste?.country ?? DEFAULT_COUNTRY_CODE;
  const signals = consolidateSignals(rawSignals, { starterMovieIds, feedback });
  const positive = signals.filter((signal) => signal.score > 0.05);
  const negative = signals.filter((signal) => signal.score < -0.05);
  const seedsPromise = loadSeeds([...positive.slice(0, 10), ...negative.slice(0, 3)], 13);
  const profilePromise = (async () => {
    const seeds = await seedsPromise;
    const likedSeeds = seeds.filter((seed) => seed.signal.score > 0.05);
    const seedVibes = await getCommunityVibes(likedSeeds.map((seed) => seed.movie.id)).catch(
      () => new Map<number, Map<string, number>>()
    );
    return {
      seeds,
      profile: buildTasteProfile({
        taste,
        signals,
        seeds: seeds.map(({ movie, signal }) => ({ movie, signal })),
        communityVibes: seedVibes,
        updatedAt: taste?.updatedAt,
      }),
    };
  })();
  const candidates = await buildCandidates({
    taste,
    profilePromise: profilePromise.then((result) => result.profile),
    likedPromise: profilePromise.then((result) =>
      result.seeds.filter((seed) => seed.signal.score > 0.05)
    ),
    country,
    context,
  });
  const { seeds, profile } = await profilePromise;
  const liked = seeds.filter((seed) => seed.signal.score > 0.05);
  const disliked = seeds.filter((seed) => seed.signal.score < -0.05);
  const candidateIds = [...candidates.keys()];
  const [excluded, communityVibes, genreCraft] = await Promise.all([
    getRecommendationExclusions(userId, candidateIds),
    getCommunityVibes(candidateIds).catch(() => new Map<number, Map<string, number>>()),
    getCommunityGenreCraft(candidateIds).catch(() => new Map()),
  ]);
  const filtered = [...candidates.values()].filter(({ movie }) => !excluded.has(movie.id));
  const scored = scoreCandidates({
    candidates: filtered,
    profile,
    taste,
    liked,
    disliked,
    communityVibes,
    genreCraft,
    context,
  });
  const items = selectDiverse(scored, 30).map((item) => item.movie);
  return {
    requestId: requestId(),
    modelVersion: MODEL_VERSION,
    context,
    items,
    tasteDna: profile.dna,
  };
}
