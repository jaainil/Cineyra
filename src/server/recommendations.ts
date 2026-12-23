/** Cineyra Taste Engine: shared candidate retrieval, Taste DNA and contextual ranking. */
import { DEFAULT_COUNTRY_CODE } from '@/constants/countries';
import { GENRE_BY_ID } from '@/constants/genres';
import { INDUSTRY_BY_KEY } from '@/constants/industries';
import { COMPANY_GENRES, MOOD_GENRES } from '@/constants/taste';
import { offlineMovies } from '@/lib/offline';
import { cacheGet, cacheIncrement, cacheSet } from '@/lib/redis';
import { VIBES, type Vibe } from '@/lib/vibes';
import { cosine, embedMovie, embedText, tasteText, weightedAverageVectors } from '@/server/embeddings';
import {
  getCommunityFeatures,
  getRecentExposure,
  getRecommendationExclusions,
  getRecommendationInputs,
  type WatchlistSeed,
} from '@/server/recommendation-data';
import {
  recordContextualImpressionReceipt,
  recordFeedImpressionReceipt,
} from '@/server/recommendation-impressions';
import { isUnreleased } from '@/server/validation';
import { MODEL_VERSION, type CommunityMood } from '@/server/recommendation-types';
import {
  affinity,
  buildTasteProfile,
  consolidateSignals,
  decay,
  INDUSTRY_COUNTRIES,
  matchingIndustries,
  POSITIVE_SEED_THRESHOLD,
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
  filmmakerName: string | null;
  seed: Seed | null;
  seedAffinity: number;
  /** Evidence per liked film that led here; agreement between films adds up. */
  seedVotes: Map<number, number>;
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
  region: number;
  fatigue: number;
};

type Scored = {
  candidate: Candidate;
  movie: RecommendationMovie;
  score: number;
  parts: Parts;
};

const CANDIDATE_DEADLINE_MS = 3500;
const MAX_POOL_CONCURRENCY = 8;
/** Liked films whose TMDB neighbours are fetched for one lineup. */
const MAX_SIMILAR_SEEDS = 5;
/** Showings on separate days before an ignored title is fully demoted. */
const FATIGUE_DAYS = 5;
const RECOMMENDATION_CACHE_TTL_SECONDS = 30 * 60;
const RECOMMENDATION_REVISION_TTL_SECONDS = 30 * 24 * 60 * 60;
const catalogById = new Map(offlineMovies.map((movie) => [movie.id, movie]));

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
  content: 0.22,
  recent: 0.06,
  emotion: 0.11,
  moodGenre: 0.04,
  craft: 0.05,
  quality: 0.1,
  popularity: 0.02,
  pool: 0.04,
  region: 0.025,
  dislike: 0.18,
  negative: 0.14,
  fatigue: 0.12,
  explorationScale: 0.13,
} as const;
function clamp01(value: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

function requestId() {
  const random = typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID().replace(/-/g, '')
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  return `rec_${random.slice(0, 48)}`;
}

function asRecommendation(movie: MovieSummary, reason?: string): RecommendationMovie {
  return reason ? { ...movie, reason } : movie;
}

/**
 * Write routes call this after profile-changing activity. The assembled feed
 * is cached in shared Redis keyed by a per-user revision counter, so bumping
 * the revision invalidates every API instance at once (unlike per-route
 * in-memory state, which Expo Router isolates per endpoint module).
 */
export async function invalidateRecommendations(userId: string) {
  await cacheIncrement(`rec:rev:${userId}`, RECOMMENDATION_REVISION_TTL_SECONDS);
}

async function recommendationCacheKey(userId: string, kind: string, suffix = '') {
  const revision = (await cacheGet<number>(`rec:rev:${userId}`)) ?? 0;
  return `rec:${kind}:v1:${userId}:${MODEL_VERSION}:${revision}${suffix}`;
}

export async function getPersonalizedRecommendations(
  userId: string,
  signal?: AbortSignal,
): Promise<RecommendationFeed> {
  const key = await recommendationCacheKey(userId, 'feed');
  const cached = await cacheGet<RecommendationFeed>(key);
  if (cached) {
    const feed = { ...cached, requestId: requestId() };
    await recordFeedImpressionReceipt(userId, feed);
    return feed;
  }
  const feed = await buildRecommendations(userId, signal);
  await cacheSet(key, feed, RECOMMENDATION_CACHE_TTL_SECONDS);
  await recordFeedImpressionReceipt(userId, feed);
  return feed;
}

function seedStrength(signal: ConsolidatedSignal) {
  return Math.abs(signal.score) * signal.confidence * decay(signal.ageDays);
}

function isLiked(seed: Seed) {
  return seed.signal.score > POSITIVE_SEED_THRESHOLD;
}

function moodEvidence(mood: CommunityMood | undefined, vibe: Vibe) {
  return mood ? (mood.counts.get(vibe) ?? 0) / (mood.reviewerCount + 8) : 0;
}

function movieIndustries(candidate: Candidate) {
  const keys = matchingIndustries(candidate.movie).map((industry) => industry.key);
  if (candidate.industryKey && !keys.includes(candidate.industryKey)) keys.push(candidate.industryKey);
  return keys;
}

function genreOverlap(genreIds: number[], genres: Set<number>) {
  if (!genreIds.length || !genres.size) return 0;
  return genreIds.filter((id) => genres.has(id)).length / genreIds.length;
}

function runtimeParams(context?: RecommendationContext) {
  if (!context?.maxRuntime) return {};
  const runtime = context.maxRuntime;
  // The released client uses 90, 120 and 300 as duration presets.
  if (runtime === 90) return { 'with_runtime.gte': 1, 'with_runtime.lte': 89 };
  if (runtime === 120) return { 'with_runtime.gte': 90, 'with_runtime.lte': 120 };
  if (runtime === 300) return { 'with_runtime.gte': 121 };
  return { 'with_runtime.gte': 1, 'with_runtime.lte': runtime };
}

function buildReason(
  scored: Pick<Scored, 'candidate' | 'parts'>,
  profile: TasteDnaProfile,
  labels?: CommunityMood,
  matchedContextMood?: Vibe
) {
  const { candidate, parts } = scored;
  const movie = candidate.movie;
  const options: { weight: number; text: string }[] = [];

  if (matchedContextMood && parts.contextMood >= 0.3) {
    options.push({
      weight: 0.6 + parts.contextMood,
      text: moodEvidence(labels, matchedContextMood) >= 0.3
        ? `Viewers describe it as ${matchedContextMood.toLowerCase()}`
        : `A genre pick for your ${matchedContextMood.toLowerCase()} mood`,
    });
  }
  if (candidate.filmmakerName) {
    options.push({ weight: 0.92, text: `${candidate.filmmakerName} worked on this film` });
  }
  if (candidate.seed && parts.seed > 0.05) {
    options.push({ weight: 0.88, text: `More like ${candidate.seed.movie.title}` });
  }
  const matchedVibes = VIBES.filter((vibe) =>
    moodEvidence(labels, vibe) >= 0.25 && affinity(profile.emotions, vibe) > 0.55
  ).slice(0, 2);
  if (matchedVibes.length) {
    options.push({
      weight: 0.8,
      text: `Matches your love of ${matchedVibes.join(' and ').toLowerCase()} films`,
    });
  }
  const learnedGenre = movie.genreIds
    .map((id) => ({ id, value: affinity(profile.genres, id) }))
    .sort((a, b) => b.value - a.value)[0];
  if (parts.learnedGenre > 0.12 && learnedGenre) {
    options.push({
      weight: 0.74,
      text: `More ${GENRE_BY_ID.get(learnedGenre.id)?.name ?? 'films'} for you`,
    });
  }
  if (parts.explicitGenre > 0 && learnedGenre && affinity(profile.genres, learnedGenre.id) > 0.5) {
    options.push({
      weight: 0.64,
      text: `More ${GENRE_BY_ID.get(learnedGenre.id)?.name ?? 'films'} for you`,
    });
  }
  const industry = movieIndustries(candidate)
    .sort((a, b) => affinity(profile.industries, b) - affinity(profile.industries, a))[0];
  if (parts.industry > 0.12 && industry) {
    options.push({
      weight: 0.68,
      text: `${INDUSTRY_BY_KEY.get(industry)?.label ?? industry} cinema, tuned to your taste`,
    });
  }
  if (parts.craft > 0.62) {
    options.push({ weight: 0.62, text: 'Its genre craft matches what you reward' });
  }
  if (profile.sampleSize >= 3 && parts.quality > 0.72 && movie.voteCount < 7000 &&
    (parts.learnedGenre > 0.12 || parts.content > 0.2)) {
    options.push({ weight: 0.52, text: 'A hidden gem that fits your taste' });
  }
  if (profile.sampleSize >= 3 && parts.novelty > 0.65) {
    options.push({ weight: 0.38, text: 'A step beyond your usual comfort zone' });
  }
  if (parts.region > 0) {
    options.push({ weight: 0.3, text: 'A film from your discovery region' });
  }
  if (parts.quality > 0.72) {
    options.push({ weight: 0.2, text: 'Well rated on TMDB' });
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
  recentLikes: Seed[];
  communityVibes: Map<number, CommunityMood>;
  genreCraft: Map<number, Map<string, { score: number; count: number }>>;
  exposure: Map<number, number>;
  country: string;
  context?: RecommendationContext;
}) {
  const { candidates, exposure, profile, taste, liked, disliked, recentLikes, communityVibes, genreCraft, country, context } = input;
  const explicitGenres = new Set(taste?.genres.map((genre) => genre.id) ?? []);
  const onboardingWeight = 10 / (10 + profile.behaviorCount);
  const activeMoods = [...new Set([
    ...(taste?.moods ?? []),
    ...profile.dna.emotions.filter((bar) => bar.affinity > 0.55).slice(0, 3).map((bar) => bar.key),
  ])] as Vibe[];
  const moodGenres = new Set(activeMoods.flatMap((mood) => MOOD_GENRES[mood] ?? []));
  const requestedMoods = VIBES.filter((vibe) => context?.moods.includes(vibe))
    .map((vibe) => ({ vibe, genres: new Set(MOOD_GENRES[vibe]) }));
  const companyGenres = new Set(
    context?.company ? COMPANY_GENRES[context.company] : []
  );
  const explicitVector = embedText([
    taste ? tasteText(taste) : '',
    ...activeMoods,
  ].join(' '));

  const laneInterests = new Map<string, Seed[]>();
  for (const seed of liked) {
    const lane = `${seed.movie.originalLanguage}:${seed.movie.genreIds[0] ?? 0}`;
    const group = laneInterests.get(lane) ?? [];
    group.push(seed);
    laneInterests.set(lane, group);
  }
  const profileVectors = [...laneInterests.values()].flatMap((group) => {
    const weights = group.map((seed) => seedStrength(seed.signal));
    const vector = weightedAverageVectors(group.map((seed, index) => ({
      vector: seed.vector,
      weight: weights[index],
    })));
    return vector ? [{ vector, strength: Math.min(1, weights.reduce((sum, value) => sum + value, 0)) }] : [];
  });
  const recentItems = [...liked, ...recentLikes].map((seed) => ({
    vector: seed.vector,
    weight: seedStrength(seed.signal) * Math.pow(0.5, seed.signal.ageDays / 45),
  }));
  const recentVector = weightedAverageVectors(recentItems);
  const recentStrength = clamp01(recentItems.reduce((sum, item) => sum + item.weight, 0));
  const exploration = (context?.exploration ?? taste?.discoveryLevel ?? 25) / 100 * WEIGHTS.explorationScale;

  return candidates.map((candidate): Scored => {
    const { movie } = candidate;
    const vector = embedMovie(movie);
    // Ignore low similarities from collisions in the inexpensive hashed vectors.
    const similarity = (other: number[]) => clamp01((cosine(vector, other) - 0.06) / 0.94);
    const content = Math.max(
      similarity(explicitVector) * 0.55 * onboardingWeight,
      ...profileVectors.map((interest) => similarity(interest.vector) * interest.strength)
    );
    const dislike = Math.max(0, ...disliked.map((seed) => similarity(seed.vector) * seedStrength(seed.signal)));
    const recent = recentVector ? similarity(recentVector) * recentStrength : 0;
    const labels = communityVibes.get(movie.id);
    const communityMood = Math.max(0, ...VIBES.map((vibe) =>
      moodEvidence(labels, vibe) * (affinity(profile.emotions, vibe) - 0.5) * 2
    ));
    const moodGenre = genreOverlap(movie.genreIds, moodGenres);
    const moodMatch = requestedMoods
      .map(({ vibe, genres }) => ({
        vibe,
        score: Math.max(moodEvidence(labels, vibe), genreOverlap(movie.genreIds, genres) * 0.45),
      }))
      .sort((a, b) => b.score - a.score)[0];
    const company = genreOverlap(movie.genreIds, companyGenres);
    const learnedGenre = Math.max(0, ...movie.genreIds.map((id) =>
      (affinity(profile.genres, id) - 0.5) * 2
    ));
    const negative = Math.max(0, ...movie.genreIds.map((id) =>
      (0.5 - affinity(profile.negativeGenres, id)) * 2
    ));
    const industryAffinity = Math.max(0, ...movieIndustries(candidate).map((key) =>
      Math.max(taste?.industries.includes(key) ? 0.55 * onboardingWeight : 0, (affinity(profile.industries, key) - 0.5) * 2)
    ));
    const languageAffinity = Math.max(0,
      (affinity(profile.languages, movie.originalLanguage) - 0.5) * 2
    );
    const quality = clamp01((movie.voteAverage * movie.voteCount + 6.5 * 100) / (movie.voteCount + 100) / 10);
    const craft = genreCraft.get(movie.id);
    let craftScore = 0;
    if (craft) {
      for (const [name, stat] of craft) {
        const id = GENRE_ID_BY_NAME.get(name.toLowerCase());
        if (!id) continue;
        if (!explicitGenres.has(id) && affinity(profile.genres, id) < 0.55) continue;
        const lift = (stat.score - 6.5) / 3.5 * stat.count / (stat.count + 20);
        craftScore = Math.max(craftScore, clamp01(lift));
      }
    }
    const popularity = clamp01(Math.log1p(movie.voteCount) / Math.log1p(20_000));
    const unfamiliar = languageAffinity < 0.1 && industryAffinity < 0.1 ? 1 : 0;
    const novelty = clamp01((1 - popularity) * 0.7 + unfamiliar * 0.3);
    const parts: Parts = {
      explicitGenre: genreOverlap(movie.genreIds, explicitGenres) * onboardingWeight,
      learnedGenre,
      industry: industryAffinity,
      language: Math.max(languageAffinity, taste?.languages.includes(movie.originalLanguage) ? 0.5 * onboardingWeight : 0),
      director: candidate.filmmakerName ? 1 : 0,
      seed: candidate.seedAffinity,
      content,
      recent,
      emotion: communityMood,
      moodGenre,
      craft: craftScore,
      quality,
      popularity,
      novelty,
      dislike,
      negative,
      pool: candidate.poolStrength,
      contextMood: moodMatch?.score ?? 0,
      company,
      region: candidate.sources.has('regional') || movie.originCountry?.includes(country) ? 1 : 0,
      // The first showing is free; each further ignored day pushes it down.
      fatigue: clamp01(((exposure.get(movie.id) ?? 0) - 1) / (FATIGUE_DAYS - 1)),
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
      parts.negative * WEIGHTS.negative -
      parts.fatigue * WEIGHTS.fatigue +
      parts.region * WEIGHTS.region;
    const score = base + parts.contextMood * 0.42 + parts.company * 0.08;
    return {
      candidate,
      score,
      parts,
      movie: asRecommendation(movie, buildReason({ candidate, parts }, profile, labels, moodMatch?.vibe)),
    };
  }).sort((a, b) => b.score - a.score || a.movie.id - b.movie.id);
}

function selectDiverse(items: Scored[], limit: number) {
  const selected = new Set<Scored>();
  const languages = new Map<string, number>();
  const genres = new Map<number, number>();
  const filmmakers = new Map<string, number>();
  // Similarity to the closest title already picked, so one lineup does not
  // fill up with near-identical films that share different genre labels.
  const closeness = new Map<Scored, number>();
  function adjustedScore(item: Scored) {
    const { genreIds, originalLanguage } = item.movie;
    const genreCount = genres.get(genreIds[0]) ?? 0;
    const languageCount = languages.get(originalLanguage) ?? 0;
    const filmmakerCount = filmmakers.get(item.candidate.filmmakerName ?? '') ?? 0;
    return item.score - Math.min(0.045, genreCount * 0.012)
      - Math.min(0.03, languageCount * 0.006) - Math.min(0.025, filmmakerCount * 0.012)
      - (closeness.get(item) ?? 0) * 0.08;
  }
  while (selected.size < Math.min(limit, items.length)) {
    let best: Scored | undefined;
    let bestScore = -Infinity;
    for (const item of items) {
      if (selected.has(item)) continue;
      const score = adjustedScore(item);
      if (score <= bestScore) continue;
      best = item;
      bestScore = score;
    }
    if (!best) break;
    selected.add(best);
    const picked = embedMovie(best.movie);
    for (const item of items) {
      if (selected.has(item)) continue;
      closeness.set(item, Math.max(closeness.get(item) ?? 0, cosine(picked, embedMovie(item.movie))));
    }
    const { genreIds, originalLanguage } = best.movie;
    const filmmaker = best.candidate.filmmakerName;
    languages.set(originalLanguage, (languages.get(originalLanguage) ?? 0) + 1);
    genres.set(genreIds[0], (genres.get(genreIds[0]) ?? 0) + 1);
    if (filmmaker) filmmakers.set(filmmaker, (filmmakers.get(filmmaker) ?? 0) + 1);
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
  initialLiked: Seed[];
  evidence: Promise<{ profile: TasteDnaProfile; liked: Seed[] }>;
  country: string;
  context?: RecommendationContext;
  signal?: AbortSignal;
}) {
  const { taste, country, context, evidence, initialLiked, signal } = input;
  const candidates = new Map<number, Candidate>();
  let poolDeadlinePassed = false;
  const runtime = runtimeParams(context);
  const deadline = new AbortController();
  const poolSignal = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;

  // Bound fan-out across every remote candidate source. TMDB has its own
  // global cap, but a single feed also queues its optional pools so one user
  // cannot occupy every upstream slot.
  let active = 0;
  const waiters: (() => void)[] = [];
  function abortError() {
    return poolSignal.reason instanceof Error
      ? poolSignal.reason
      : new Error('Candidate retrieval deadline reached');
  }
  async function limited<T>(work: () => Promise<T>): Promise<T> {
    if (poolSignal.aborted) throw abortError();
    if (active >= MAX_POOL_CONCURRENCY) {
      await new Promise<void>((resolve, reject) => {
        const wake = () => {
          poolSignal.removeEventListener('abort', onAbort);
          resolve();
        };
        const onAbort = () => {
          const index = waiters.indexOf(wake);
          if (index >= 0) waiters.splice(index, 1);
          reject(abortError());
        };
        waiters.push(wake);
        poolSignal.addEventListener('abort', onAbort, { once: true });
      });
      if (poolSignal.aborted) throw abortError();
    }
    active += 1;
    try {
      poolSignal.throwIfAborted();
      return await work();
    } finally {
      active -= 1;
      const next = waiters.shift();
      if (next) next();
    }
  }
  const remote = <T>(work: () => Promise<T>) => limited(work);

  function addPool(
    movies: MovieSummary[],
    options: {
      industryKey?: string;
      filmmakerName?: string;
      seed?: Seed;
      strength?: number;
      source: string;
    }
  ) {
    const { industryKey, filmmakerName, seed, strength = 1, source } = options;
    const seedWeight = seed ? seedStrength(seed.signal) : 0;
    if (poolDeadlinePassed || poolSignal.aborted) return;
    for (const [index, movie] of movies.entries()) {
      if (!Number.isInteger(movie.id) || movie.id < 1 || movie.id > 2_147_483_647 || !movie.posterPath) continue;
      // Recommend what can be watched tonight; upcoming films have the calendar.
      if (isUnreleased(movie.releaseDate)) continue;
      if (movie.voteCount < 60 && !seed && !filmmakerName) continue;
      const candidate = candidates.get(movie.id) ?? {
        movie,
        industryKey: null,
        filmmakerName: null,
        seed: null,
        seedAffinity: 0,
        seedVotes: new Map<number, number>(),
        poolStrength: 0,
        sources: new Set<string>(),
      };
      if (source !== 'catalog' && (movie.originCountry?.length || candidate.sources.has('catalog') && candidate.sources.size === 1)) {
        candidate.movie = movie;
      }
      if (industryKey) candidate.industryKey = industryKey;
      if (filmmakerName && (!candidate.filmmakerName || filmmakerName < candidate.filmmakerName)) {
        candidate.filmmakerName = filmmakerName;
      }
      if (seed) {
        // TMDB lists the closest matches first.
        const vote = seedWeight * (1 - 0.4 * index / movies.length);
        const strongest = Math.max(0, ...candidate.seedVotes.values());
        if (vote > strongest || (vote === strongest && seed.movie.id < (candidate.seed?.movie.id ?? Infinity))) {
          candidate.seed = seed;
        }
        candidate.seedVotes.set(seed.movie.id, Math.max(vote, candidate.seedVotes.get(seed.movie.id) ?? 0));
        candidate.seedAffinity = 1 - [...candidate.seedVotes.values()]
          .reduce((miss, value) => miss * (1 - clamp01(value)), 1);
      }
      candidate.poolStrength = Math.max(candidate.poolStrength, strength);
      candidate.sources.add(source);
      candidates.set(movie.id, candidate);
    }
  }

  const requestedGenres = new Map<number, Promise<MovieSummary[]>>();
  const genrePool = (genre: number, strength: number, source: string) => {
    let pool = requestedGenres.get(genre);
    if (!pool) {
      pool = remote(() => discoverMoviePool({
        with_genres: genre,
        sort_by: 'vote_average.desc',
        'vote_count.gte': 150,
        ...runtime,
      }, 1, country, poolSignal));
      requestedGenres.set(genre, pool);
    }
    return pool.then((movies) => addPool(movies, { strength, source }));
  };

  const industryPool = (key: string) => {
    const language = INDUSTRY_BY_KEY.get(key)?.language;
    if (!language) return Promise.resolve();
    return remote(() => discoverMoviePool({
      with_original_language: language,
      with_origin_country: INDUSTRY_COUNTRIES[key],
      sort_by: 'vote_average.desc',
      'vote_count.gte': 60,
      ...runtime,
    }, 1, country, poolSignal)).then((movies) =>
      addPool(movies, { industryKey: key, strength: 0.6, source: 'industry' })
    );
  };

  const languagePool = (language: string, genre?: number) =>
    remote(() => discoverMoviePool({
      with_original_language: language,
      ...(genre ? { with_genres: genre } : {}),
      sort_by: 'vote_average.desc',
      'vote_count.gte': 120,
      ...runtime,
    }, 1, country, poolSignal)).then((movies) => addPool(movies, { strength: 0.42, source: 'language' }));

  const requestedSeeds = new Set<number>();
  function similarPools(seeds: Seed[]) {
    if (context?.maxRuntime) return [];
    const remaining = seeds.filter((seed) => !requestedSeeds.has(seed.movie.id)).slice(0, MAX_SIMILAR_SEEDS - requestedSeeds.size);
    return remaining.map((seed) => {
      requestedSeeds.add(seed.movie.id);
      return remote(() => getMovieRecommendationPool(seed.movie.id, poolSignal)).then((movies) =>
        addPool(movies, { seed, strength: 0.65, source: 'seed-similar' })
      );
    });
  }

  const tasks: Promise<void>[] = [
    remote(() => discoverMoviePool({ sort_by: 'vote_average.desc', 'vote_count.gte': 800, ...runtime }, 1, country, poolSignal))
      .then((movies) => addPool(movies, { strength: 0.38, source: 'quality' })),
    ...similarPools(initialLiked),
  ];
  // Add the bundled baseline before optional remote pools can hit their deadline.
  if (!context?.maxRuntime) {
    addPool(offlineMovies, { strength: 0.24, source: 'catalog' });
    tasks.push(remote(() => getTrendingMoviePool(poolSignal)).then((movies) =>
      addPool(movies, { strength: 0.3, source: 'trending' })
    ));
    // A controlled exploration pool, deliberately behind the main shelves.
    tasks.push(remote(() => discoverMoviePool({
      sort_by: 'vote_average.desc',
      'vote_count.gte': 100,
    }, 2, country, poolSignal)).then((movies) => addPool(movies, { strength: 0.18, source: 'exploration' })));
  }
  tasks.push(remote(() => discoverMoviePool({
    with_origin_country: country,
    sort_by: 'popularity.desc',
    'vote_count.gte': 60,
    ...runtime,
  }, 1, country, poolSignal)).then((movies) => addPool(movies, { strength: 0.3, source: 'regional' })));

  const tasteGenres = [...new Set((taste?.genres ?? []).map((genre) => genre.id))]
    .filter((id) => Number.isInteger(id));
  for (const genre of tasteGenres.slice(0, 5)) {
    tasks.push(genrePool(genre, 0.45, 'explicit-genre'));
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
    if (!Number.isInteger(director.id) || director.id <= 0) continue;
    tasks.push(remote(() => discoverMoviePool({
      with_crew: director.id,
      sort_by: 'popularity.desc',
      'vote_count.gte': 10,
      ...runtime,
    }, 1, country, poolSignal)).then((movies) =>
      addPool(movies, { filmmakerName: director.name, strength: 0.7, source: 'filmmaker' })
    ));
  }

  const immediateMoodGenres = new Set<number>();
  const immediateMoods = [...new Set([...(context?.moods ?? []), ...(taste?.moods ?? [])])] as Vibe[];
  for (const genre of new Set(immediateMoods.flatMap((mood) => MOOD_GENRES[mood] ?? []))) {
    immediateMoodGenres.add(genre);
    if (immediateMoodGenres.size >= 5) break;
  }
  for (const genre of immediateMoodGenres) {
    tasks.push(genrePool(genre, 0.5, 'mood'));
  }

  if (context?.company && COMPANY_GENRES[context.company].length) {
    const genres = COMPANY_GENRES[context.company].slice(0, 4);
    tasks.push(remote(() => discoverMoviePool({
      with_genres: genres.join('|'),
      sort_by: 'vote_average.desc',
      'vote_count.gte': 150,
      ...runtime,
    }, 1, country, poolSignal)).then((movies) => addPool(movies, { strength: 0.52, source: 'company' })));
  }

  const dependent = (async () => {
    const { profile, liked } = await evidence;
    if (poolDeadlinePassed) return;
    const extra: Promise<void>[] = [];

    const dnaGenres = profile.dna.genres
      .filter((bar) => bar.affinity > 0.6)
      .map((bar) => Number(bar.key))
      .filter((id) => Number.isInteger(id) && !tasteGenres.includes(id));
    for (const genre of dnaGenres.slice(0, Math.max(0, 5 - tasteGenres.length))) {
      extra.push(genrePool(genre, 0.45, 'learned-genre'));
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
    const dnaMoodGenres = [...new Set(dnaMoods.flatMap((mood) => MOOD_GENRES[mood] ?? []))]
      .filter((genre) => !immediateMoodGenres.has(genre));
    for (const genre of dnaMoodGenres.slice(0, Math.max(0, 5 - immediateMoodGenres.size))) {
      extra.push(genrePool(genre, 0.5, 'mood'));
    }

    extra.push(...similarPools(liked));
    await Promise.allSettled(extra);
  })();
  tasks.push(dependent);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    await Promise.race([
      Promise.allSettled(tasks),
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          deadline.abort(new Error('Candidate retrieval deadline reached'));
          resolve();
        }, CANDIDATE_DEADLINE_MS);
      }),
      new Promise<void>((resolve) => {
        if (!signal) return;
        onAbort = resolve;
        if (signal.aborted) resolve();
        else signal.addEventListener('abort', onAbort, { once: true });
      }),
    ]);
  } finally {
    poolDeadlinePassed = true;
    clearTimeout(timer);
    if (signal && onAbort) signal.removeEventListener('abort', onAbort);
    if (!deadline.signal.aborted) deadline.abort(new Error('Candidate retrieval finished'));
  }
  if (signal?.aborted) signal.throwIfAborted();
  return candidates;
}

function assembleRails(input: {
  selected: Scored[];
  rest: Scored[];
  profile: TasteDnaProfile;
  liked: Seed[];
  watchlist: RecommendationMovie[];
}) {
  const { selected, profile, liked, watchlist } = input;
  const hero = selected[0];
  if (!hero) return { hero: null, heroReason: undefined, rails: [] as RecommendationRail[], reserve: [] };
  const used = new Set<number>([hero.movie.id]);
  const rails: RecommendationRail[] = [];
  const pool = [...selected, ...input.rest.slice(0, 120)];

  function take(items: Scored[], limit: number, key: string, title: string) {
    const movies = items.filter((item) => !used.has(item.movie.id)).slice(0, limit).map((item) => item.movie);
    if (movies.length < 4 || rails.length >= 6) return;
    for (const movie of movies) used.add(movie.id);
    rails.push({ key, title, movies });
  }

  take(selected.slice(1), 11, 'for-you', 'Picked for you');

  const topSeed = liked[0];
  if (topSeed) {
    const because = pool
      .filter((item) => item.candidate.seed?.movie.id === topSeed.movie.id)
      .sort((a, b) => b.score - a.score);
    take(because, 10, 'because-you-loved', `More like ${topSeed.movie.title}`);
  }

  const moodBars = profile.dna.emotions.filter((bar) => bar.affinity > 0.55).slice(0, 2);
  if (moodBars.length) {
    const moodItems = pool
      .filter((item) => item.parts.emotion > 0.1 || item.parts.moodGenre > 0.4)
      .sort((a, b) => b.parts.emotion - a.parts.emotion || b.score - a.score);
    take(moodItems, 10, 'matching-your-mood', 'Matching your mood');
  }

  const hidden = pool.filter((item) =>
    item.movie.voteCount >= 60 && item.movie.voteCount < 3000 && item.parts.quality > 0.7
  ).sort((a, b) =>
    (b.parts.quality * 0.6 + b.parts.learnedGenre * 0.4) -
    (a.parts.quality * 0.6 + a.parts.learnedGenre * 0.4)
  );
  take(hidden, 10, 'hidden-gems', 'Hidden gems for you');

  if (watchlist.length) {
    const movies = watchlist.slice(0, 12);
    if (movies.length >= 4) {
      rails.push({ key: 'watchlist', title: 'From your watchlist', movies });
    }
  }

  const filmmakers = pool
    .filter((item) => item.candidate.filmmakerName)
    .sort((a, b) => b.score - a.score);
  if (filmmakers.length) {
    take(filmmakers, 10, 'directors-you-love', 'From your favorite filmmakers');
  }

  const beyond = pool.filter((item) =>
    item.parts.explicitGenre < 0.25 && item.parts.industry < 0.55 &&
    item.parts.language < 0.45 && item.parts.content > 0.18
  ).sort((a, b) =>
    (b.parts.content + b.parts.novelty) - (a.parts.content + a.parts.novelty)
  );
  take(beyond, 10, 'beyond-comfort', 'Beyond your comfort zone');

  const reserve = [...selected.slice(1), ...input.rest.slice(0, 60)]
    .filter((item) => !used.has(item.movie.id))
    .slice(0, 12)
    .map((item) => item.movie);

  return {
    hero: asRecommendation(hero.movie, hero.movie.reason),
    heroReason: hero.movie.reason,
    rails,
    reserve,
  };
}

async function buildRecommendations(userId: string, signal?: AbortSignal): Promise<RecommendationFeed> {
  const input = await getRecommendationInputs(userId);
  const { taste } = input;
  const empty: RecommendationFeed = {
    requestId: requestId(),
    modelVersion: MODEL_VERSION,
    personalized: false,
    hero: null,
    rails: [],
    taste,
    tasteDna: null,
  };

  const signals = consolidateSignals(input.signals, input);
  const tastePreferences = !!taste && (
    taste.genres.length > 0 ||
    taste.industries.length > 0 ||
    taste.languages.length > 0 ||
    taste.moods.length > 0 ||
    taste.directors.length > 0
  );
  const tasteSignals = signals.some((signal) =>
    signal.score > POSITIVE_SEED_THRESHOLD || signal.score < 0 || Object.keys(signal.genreRatings).length
  );
  if (!tasteSignals && !tastePreferences) return empty;

  const { scored, profile, liked, watchlist } = await rankRecommendations(userId, input, signals, undefined, signal);
  const selected = selectDiverse(scored, 16);
  const selectedIds = new Set(selected.map((item) => item.movie.id));
  const rest = scored.filter((item) => !selectedIds.has(item.movie.id));
  const assembled = assembleRails({ selected, rest, profile, liked, watchlist });
  if (!assembled.hero) return { ...empty, tasteDna: profile.dna };

  return {
    ...empty,
    personalized: true,
    hero: assembled.hero,
    heroReason: assembled.heroReason,
    rails: assembled.rails,
    reserve: assembled.reserve,
    taste,
    tasteDna: profile.dna,
  };
}

async function rankRecommendations(
  userId: string,
  input: Awaited<ReturnType<typeof getRecommendationInputs>>,
  signals: ConsolidatedSignal[],
  context?: RecommendationContext,
  signal?: AbortSignal,
) {
  const { taste, starterMovieIds, watchlist } = input;
  const country = taste?.country ?? DEFAULT_COUNTRY_CODE;
  const seedSignals = [
    ...signals.filter((signal) => signal.score > POSITIVE_SEED_THRESHOLD).slice(0, 12),
    ...signals.filter((signal) => signal.score < -0.05).slice(0, 4),
  ];
  const loaded = new Map<number, Seed>();
  const remainingLookups = { positive: 6, negative: 2 };
  // Seed details are useful evidence but must never outlive the candidate
  // deadline: abort their TMDB reads once the retrieval window closes.
  const seedAbort = new AbortController();
  const seedSignal = signal
    ? AbortSignal.any([signal, seedAbort.signal])
    : seedAbort.signal;
  const seedTimer = setTimeout(() => {
    seedAbort.abort(new Error('Seed detail deadline reached'));
  }, CANDIDATE_DEADLINE_MS);
  const loads = seedSignals.map(async (seed) => {
    let movie = catalogById.get(seed.movieId);
    if (!movie) {
      const kind = seed.score > 0 ? 'positive' : 'negative';
      if (!remainingLookups[kind]) return;
      remainingLookups[kind] -= 1;
      seedSignal.throwIfAborted();
      movie = await getMovieSummary(seed.movieId, seedSignal).catch(() => undefined);
    }
    if (movie) loaded.set(seed.movieId, { movie, signal: seed, vector: embedMovie(movie) });
  });
  const currentSeeds = () => seedSignals.flatMap((signal) => loaded.get(signal.movieId) ?? []);
  const evidence = Promise.allSettled(loads).then(() => {
    const seeds = currentSeeds();
    return {
      profile: buildTasteProfile({ taste, signals, seeds, updatedAt: taste?.updatedAt }),
      liked: seeds.filter(isLiked),
    };
  });
  void evidence.then(
    () => clearTimeout(seedTimer),
    () => clearTimeout(seedTimer)
  );
  const candidates = await buildCandidates({ taste, evidence, country, context, signal, initialLiked: currentSeeds().filter(isLiked) });
  // Freeze the available metadata at the retrieval deadline; late detail calls
  // warm TMDB's cache for next time without blocking this response.
  const seeds = currentSeeds();
  const liked = seeds.filter(isLiked);
  const disliked = seeds.filter((seed) => seed.signal.score < -0.05);
  // A review like can nudge recent relevance using bundled metadata, with no extra TMDB fetch.
  const recentLikes = signals.filter((signal) =>
    signal.score > 0 && signal.score <= POSITIVE_SEED_THRESHOLD &&
    signal.sources.includes('like') && !signal.verdict && signal.rating === null && catalogById.has(signal.movieId)
  ).slice(0, 2).map((signal) => {
    const movie = catalogById.get(signal.movieId)!;
    return { movie, signal, vector: embedMovie(movie) };
  });
  for (const id of starterMovieIds) candidates.delete(id);
  for (const item of input.feedback) {
    if (item.action === 'more_like_this') candidates.delete(item.movieId);
  }

  const watchlistIds = context ? [] : watchlist.map((item) => item.movieId);
  const [{ excluded, saved }, community, exposure] = await Promise.all([
    getRecommendationExclusions(userId, [...new Set([...candidates.keys(), ...watchlistIds])]),
    getCommunityFeatures([...new Set([...candidates.keys(), ...liked.map((seed) => seed.movie.id)])])
      .catch(() => ({ moods: new Map(), craft: new Map() })),
    // Someone filtering by mood is asking now, so do not hold back good answers.
    context ? new Map<number, number>()
      : getRecentExposure(userId, [...candidates.keys()]).catch(() => new Map<number, number>()),
  ]);
  const profile = buildTasteProfile({ taste, signals, seeds, communityVibes: community.moods, updatedAt: taste?.updatedAt });
  const filtered = [...candidates.values()].filter(({ movie }) =>
    !excluded.has(movie.id) && (!context || !saved.has(movie.id))
  );
  const scored = scoreCandidates({
    candidates: filtered,
    profile,
    taste,
    liked,
    disliked,
    recentLikes,
    communityVibes: community.moods,
    genreCraft: community.craft,
    exposure,
    country,
    context,
  });

  const watchlistScores = new Map(scored.filter((item) => saved.has(item.movie.id))
    .map((item) => [item.movie.id, item]));
  const savedMovies = watchlist
    .filter((item) => saved.has(item.movieId) && !excluded.has(item.movieId))
    .sort((a, b) => (watchlistScores.get(b.movieId)?.score ?? Number.MIN_SAFE_INTEGER) -
      (watchlistScores.get(a.movieId)?.score ?? Number.MIN_SAFE_INTEGER))
    .map((item) => asRecommendation(watchlistScores.get(item.movieId)?.candidate.movie ?? watchlistMovie(item), 'On your watchlist'));

  return { scored: scored.filter((item) => !saved.has(item.movie.id)), profile, liked, watchlist: savedMovies };
}

/** Mood / runtime / company / exploration discovery. Uses no generative AI. */
export async function getContextualRecommendations(
  userId: string,
  context: RecommendationContext,
  signal?: AbortSignal,
): Promise<ContextualRecommendation> {
  const cacheSuffix = ':' + JSON.stringify([
    context.moods, context.maxRuntime, context.company, context.exploration,
  ]);
  const cacheKey = await recommendationCacheKey(userId, 'contextual', cacheSuffix);
  const cached = await cacheGet<ContextualRecommendation>(cacheKey);
  if (cached) {
    const result = { ...cached, requestId: requestId() };
    await recordContextualImpressionReceipt(userId, result);
    return result;
  }

  const input = await getRecommendationInputs(userId);
  const signals = consolidateSignals(input.signals, input);
  const { scored, profile } = await rankRecommendations(userId, input, signals, context, signal);
  const items = selectDiverse(scored, 30).map((item) => item.movie);
  const result: ContextualRecommendation = {
    requestId: requestId(),
    modelVersion: MODEL_VERSION,
    context,
    items,
    tasteDna: profile.dna,
  };
  await cacheSet(cacheKey, result, RECOMMENDATION_CACHE_TTL_SECONDS);
  await recordContextualImpressionReceipt(userId, result);
  return result;
}
