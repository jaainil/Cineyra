import catalogJson from '@/data/catalog.json';

import { DEFAULT_COUNTRY_CODE, normalizeCountryCode, tmdbRegion } from '@/constants/countries';
import { getRedis, redisKey } from '@/lib/redis';
import { UpstreamError, isUpstreamNotFound } from '@/server/http-error';
import { daysFromToday, pickTvRelease } from '@/lib/tv-release';

import type {
  CastMember,
  MediaKind,
  SearchItem,
  CompanyDetail,
  CrewMember,
  CollectionInfo,
  Genre,
  HomeFeed,
  HomeSectionSource,
  InterestWindow,
  MovieDetail,
  MovieSummary,
  PersonCredit,
  PersonDetail,
  PersonSearchResult,
  ProductionCompany,
  ProductionCountry,
  SearchResults,
  WatchProvider,
} from '@/types/movie';
import type { EpisodeInfo, Network, NewTvRelease } from '@/types/tv';

type RawRecord = Record<string, any>;

/**
 * Third-party URLs are handed to the client to open in a browser, so only
 * absolute HTTPS URLs survive — never javascript:/data:/intent: schemes or
 * schemeless strings smuggled into upstream metadata.
 */
function readHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** YouTube video ids are `[A-Za-z0-9_-]`; anything else is not a trailer key. */
function readTrailerKey(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{6,24}$/.test(value) ? value : null;
}

/**
 * Some networks block DNS for api.themoviedb.org. Those lookups hang and use up
 * Node's few DNS threads, so Redis and Postgres time out too. Set
 * TMDB_API_BASE_URL=https://api.tmdb.org/3 there.
 */
const TMDB_BASE = (process.env.TMDB_API_BASE_URL || 'https://api.themoviedb.org/3').replace(/\/+$/, '');
/** Default TTL for search and short-lived catalog reads. */
const CACHE_TTL = 5 * 60 * 1000;
const MOVIE_POOL_TTL = 60 * 60 * 1000;
const NEGATIVE_TTL = 2 * 60 * 1000;
const FRESH_STALE_EXTRA = 30 * 60 * 1000;
const MAX_CONCURRENT_FETCHES = 12;

type CacheEntry<T = unknown> = {
  at: number;
  data?: T;
  negative?: boolean;
  /** Upstream status (e.g. 404) to replay from the negative cache. */
  negativeStatus?: number;
};

type SharedRequest = {
  promise: Promise<unknown>;
  controller: AbortController;
  consumers: number;
};

const cache = new Map<string, CacheEntry>();
const pending = new Map<string, SharedRequest>();

let activeFetches = 0;
const fetchWaiters: (() => void)[] = [];

function abortReason(signal: AbortSignal, fallback: string) {
  return signal.reason ?? new Error(fallback);
}

async function withFetchSlot<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  if (activeFetches >= MAX_CONCURRENT_FETCHES) {
    await new Promise<void>((resolve, reject) => {
      const wake = () => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      const onAbort = () => {
        const index = fetchWaiters.indexOf(wake);
        if (index >= 0) fetchWaiters.splice(index, 1);
        reject(abortReason(signal!, 'TMDB request aborted'));
      };
      fetchWaiters.push(wake);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    signal?.throwIfAborted();
  }
  activeFetches += 1;
  try {
    return await work();
  } finally {
    activeFetches -= 1;
    const next = fetchWaiters.shift();
    if (next) next();
  }
}

function rememberLocal(key: string, entry: CacheEntry) {
  cache.delete(key);
  cache.set(key, entry);
  if (cache.size > 500) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
}

function redisCacheKey(cacheKey: string) {
  return `tmdb:v1:${cacheKey}`;
}

async function readRedisEntry<T>(cacheKey: string): Promise<CacheEntry<T> | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    return (await redis.get<CacheEntry<T>>(redisKey(redisCacheKey(cacheKey)))) ?? null;
  } catch {
    return null;
  }
}

async function writeRedisEntry(cacheKey: string, entry: CacheEntry, ttlMs: number) {
  const redis = getRedis();
  if (!redis) return;
  try {
    const seconds = Math.max(1, Math.ceil(ttlMs / 1000));
    await redis.set(redisKey(redisCacheKey(cacheKey)), entry, { ex: seconds });
  } catch {
    // Shared cache writes are best effort.
  }
}

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortReason(signal, 'TMDB request aborted'));
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(abortReason(signal!, 'TMDB request aborted'));
    };
    const cleanup = () => signal?.removeEventListener('abort', onAbort);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchTmdb<T>(
  url: URL,
  path: string,
  cacheKey: string,
  ttl: number,
  freshOnly: boolean,
  signal: AbortSignal
): Promise<T> {
  const redis = getRedis();
  const lockKey = redis ? redisKey(`${redisCacheKey(cacheKey)}:lock`) : null;
  let hasLock = true;
  if (redis && lockKey && !freshOnly) {
    try {
      hasLock = Boolean(
        await redis.set(lockKey, '1', { nx: true, px: 8000 })
      );
      if (!hasLock) {
        // Another instance is already refreshing this key. Give it a short
        // moment to publish the fresh value before falling back to our fetch.
        for (let attempt = 0; attempt < 3; attempt += 1) {
          await wait(120, signal);
          const entry = await readRedisEntry<T>(cacheKey);
          if (entry?.data !== undefined && entry.negative !== true && Date.now() - entry.at < ttl) {
            rememberLocal(cacheKey, entry);
            return entry.data;
          }
        }
      }
    } catch (error) {
      signal.throwIfAborted();
      hasLock = true;
      void error;
    }
  }

  try {
    return await withFetchSlot(async () => {
      const timeout = AbortSignal.timeout(8000);
      const requestSignal = AbortSignal.any([signal, timeout]);
      const response = await fetch(url, {
        headers: { accept: 'application/json' },
        signal: requestSignal,
      });
      if (!response.ok) {
        throw new UpstreamError('tmdb', `TMDB ${response.status} for ${path}`, response.status);
      }
      const data = (await response.json()) as T;
      const now = Date.now();
      const entry: CacheEntry<T> = { at: now, data };
      rememberLocal(cacheKey, entry);
      if (!freshOnly) {
        const staleExtra = ttl <= CACHE_TTL ? CACHE_TTL : FRESH_STALE_EXTRA;
        await writeRedisEntry(cacheKey, entry, ttl + staleExtra);
      }
      return data;
    }, signal);
  } catch (error) {
    // A caller/consumer abort is not an upstream outage; don't poison the
    // negative cache for the next request.
    if (signal.aborted) throw error;
    const upstream = error instanceof UpstreamError
      ? error
      : new UpstreamError(
          'tmdb',
          error instanceof Error ? error.message : 'TMDB request failed',
          undefined,
          { cause: error }
        );
    const entry: CacheEntry = {
      at: Date.now(),
      negative: true,
      negativeStatus: upstream.upstreamStatus,
    };
    rememberLocal(cacheKey, entry);
    if (!freshOnly) await writeRedisEntry(cacheKey, entry, NEGATIVE_TTL);
    throw upstream;
  } finally {
    if (redis && lockKey && hasLock) void redis.del(lockKey).catch(() => undefined);
  }
}

/**
 * Deduplicates concurrent TMDB reads per cache key. Each caller has its own
 * abort listener; the underlying fetch is only cancelled once every caller
 * has aborted, so one request timing out never breaks another user's read.
 */
function scheduleShared<T>(
  cacheKey: string,
  url: URL,
  path: string,
  ttl: number,
  freshOnly: boolean,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(abortReason(signal, 'TMDB request aborted'));
  }
  let shared = pending.get(cacheKey);
  if (!shared) {
    const controller = new AbortController();
    const promise = fetchTmdb<T>(url, path, cacheKey, ttl, freshOnly, controller.signal)
      .finally(() => {
        if (pending.get(cacheKey) === shared) pending.delete(cacheKey);
      });
    shared = { promise, controller, consumers: 0 };
    pending.set(cacheKey, shared);
  }
  const current = shared;
  current.consumers += 1;
  if (!signal) return current.promise as Promise<T>;

  return new Promise<T>((resolve, reject) => {
    let released = false;
    const release = (aborted: boolean) => {
      if (released) return;
      released = true;
      current.consumers -= 1;
      if (!aborted || current.consumers > 0) return;
      if (pending.get(cacheKey) === current) pending.delete(cacheKey);
      current.controller.abort(abortReason(signal, 'TMDB request aborted'));
    };
    const onAbort = () => {
      release(true);
      reject(abortReason(signal, 'TMDB request aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    current.promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        if (released) return;
        release(false);
        resolve(value as T);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        if (released) return;
        release(false);
        reject(error);
      }
    );
  });
}

async function tmdb<T>(
  path: string,
  params: Record<string, string | number | undefined> = {},
  ttl = CACHE_TTL,
  signal?: AbortSignal,
): Promise<T> {
  signal?.throwIfAborted();
  const key = process.env.TMDB_API_KEY;
  if (!key) throw new UpstreamError('tmdb', 'TMDB_API_KEY is not configured');

  const url = new URL(TMDB_BASE + path);
  url.searchParams.set('language', 'en-US');
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') url.searchParams.set(name, String(value));
  }

  const cacheKey = url.pathname + url.search;
  const now = Date.now();

  const local = cache.get(cacheKey);
  if (local && !local.negative && Date.now() - local.at < ttl) return local.data as T;
  if (local?.negative && now - local.at < NEGATIVE_TTL) {
    throw new UpstreamError('tmdb', `TMDB negative cache for ${path}`, local.negativeStatus ?? 503);
  }

  const redisEntry = await readRedisEntry<T>(cacheKey);
  if (redisEntry) {
    if (redisEntry.negative && now - redisEntry.at < NEGATIVE_TTL) {
      rememberLocal(cacheKey, redisEntry);
      throw new UpstreamError(
        'tmdb',
        `TMDB negative cache for ${path}`,
        redisEntry.negativeStatus ?? 503
      );
    }
    if (redisEntry.data !== undefined) {
      rememberLocal(cacheKey, redisEntry);
      if (now - redisEntry.at < ttl) return redisEntry.data;
      const staleWindow = ttl <= CACHE_TTL ? CACHE_TTL : FRESH_STALE_EXTRA;
      if (now - redisEntry.at < ttl + staleWindow) {
        url.searchParams.set('api_key', key);
        // Stale-while-revalidate: serve immediately and refresh in the background.
        void scheduleShared(cacheKey, new URL(url), path, ttl, false).catch(() => undefined);
        return redisEntry.data;
      }
    }
  }

  url.searchParams.set('api_key', key);
  const freshOnly = !getRedis();
  return scheduleShared<T>(cacheKey, url, path, ttl, freshOnly, signal);
}

function normalizeSummary(raw: RawRecord): MovieSummary {
  return {
    id: Number(raw.id),
    mediaType: 'movie',
    title: raw.title ?? raw.name ?? 'Untitled',
    ...(typeof raw.original_title === 'string' ? { originalTitle: raw.original_title } : {}),
    overview: raw.overview ?? '',
    posterPath: raw.poster_path ?? null,
    backdropPath: raw.backdrop_path ?? null,
    releaseDate: raw.release_date ?? null,
    voteAverage: Number(raw.vote_average ?? 0),
    voteCount: Number(raw.vote_count ?? 0),
    genreIds: Array.isArray(raw.genre_ids)
      ? raw.genre_ids.map(Number)
      : Array.isArray(raw.genres) ? raw.genres.map((genre: RawRecord) => Number(genre.id)) : [],
    originalLanguage: raw.original_language ?? 'en',
    ...(Array.isArray(raw.origin_country) ? { originCountry: normalizeOriginCountries(raw) } : {}),
    popularity: Number(raw.popularity ?? 0),
  };
}

const KEY_CREW_JOBS = ['Director', 'Screenplay', 'Writer', 'Producer', 'Executive Producer'];

function normalizeCast(credits: RawRecord | undefined): { cast: CastMember[]; crew: CrewMember[] } {
  const cast = Array.isArray(credits?.cast)
    ? credits.cast.slice(0, 18).map((person: RawRecord) => ({
        id: Number(person.id),
        name: person.name ?? '',
        character: person.character ?? '',
        profilePath: person.profile_path ?? null,
        order: Number(person.order ?? 0),
      }))
    : [];

  // One row per person, keeping their most important credit. Directors come
  // first, then writers, then producers.
  const priority = new Map(KEY_CREW_JOBS.map((job, index) => [job, index]));
  const byPerson = new Map<number, { person: RawRecord; job: string }>();
  for (const person of Array.isArray(credits?.crew) ? credits.crew : []) {
    if (!KEY_CREW_JOBS.includes(person.job)) continue;
    const id = Number(person.id);
    if (!Number.isSafeInteger(id)) continue;
    const existing = byPerson.get(id);
    if (!existing || (priority.get(person.job) ?? 99) < (priority.get(existing.job) ?? 99)) {
      byPerson.set(id, { person, job: person.job });
    }
  }

  const crew = [...byPerson.values()]
    .sort((a, b) => (priority.get(a.job) ?? 99) - (priority.get(b.job) ?? 99))
    .slice(0, 12)
    .map(({ person, job }) => ({
      id: Number(person.id),
      name: person.name ?? '',
      job,
      profilePath: person.profile_path ?? null,
    }));

  return { cast, crew };
}

function normalizeProductionCompanies(raw: RawRecord): ProductionCompany[] {
  if (!Array.isArray(raw.production_companies)) return [];
  return raw.production_companies
    .map((company: RawRecord) => ({
      id: Number(company.id),
      name: company.name ?? '',
      logoPath: company.logo_path ?? null,
      originCountry: company.origin_country ?? null,
    }))
    .filter((company: ProductionCompany) => Number.isSafeInteger(company.id) && !!company.name)
    .slice(0, 10);
}

function normalizeProviders(
  raw: RawRecord | undefined,
  country: string = DEFAULT_COUNTRY_CODE
): {
  providers: WatchProvider[];
  streamingLink: string | null;
} {
  const results = raw?.results as RawRecord | undefined;
  if (!results) return { providers: [], streamingLink: null };

  // Availability is regional: never show another country's services.
  const region = results[tmdbRegion(country)] as RawRecord | undefined;
  if (!region) return { providers: [], streamingLink: null };

  const groups = [region.flatrate, region.free, region.ads, region.rent, region.buy];
  const seen = new Set<number>();
  const providers: WatchProvider[] = [];

  for (const group of groups) {
    if (!Array.isArray(group)) continue;
    for (const provider of group) {
      const id = Number(provider.provider_id);
      if (seen.has(id)) continue;
      seen.add(id);
      providers.push({
        id,
        name: provider.provider_name ?? '',
        logoPath: provider.logo_path ?? null,
      });
    }
  }

  return { providers: providers.slice(0, 8), streamingLink: readHttpsUrl(region.link) };
}

function normalizeCountries(raw: RawRecord): ProductionCountry[] {
  if (!Array.isArray(raw.production_countries)) return [];
  return raw.production_countries
    .map((country: RawRecord) => ({
      code: String(country.iso_3166_1 ?? ''),
      name: String(country.name ?? ''),
    }))
    .filter((country: ProductionCountry) => !!country.code && !!country.name)
    .slice(0, 12);
}

function normalizeOriginCountries(raw: RawRecord): string[] {
  if (!Array.isArray(raw.origin_country)) return [];
  return raw.origin_country
    .map((code: unknown) => String(code))
    .filter(Boolean)
    .slice(0, 12);
}

function normalizeCollection(raw: RawRecord): CollectionInfo | null {
  const collection = raw.belongs_to_collection;
  if (!collection || collection.id === undefined || collection.id === null) return null;
  return {
    id: Number(collection.id),
    name: String(collection.name ?? ''),
    posterPath: (collection.poster_path ?? null) as string | null,
    backdropPath: (collection.backdrop_path ?? null) as string | null,
  };
}

function normalizeEpisodeInfo(raw: RawRecord | null | undefined): EpisodeInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    number: Number(raw.episode_number ?? 0),
    season: Number(raw.season_number ?? 0),
    title: String(raw.name ?? ''),
    airDate: (raw.air_date || null) as string | null,
    overview: String(raw.overview ?? ''),
    stillPath: (raw.still_path || null) as string | null,
  };
}

function normalizeNetworks(raw: RawRecord): Network[] {
  if (!Array.isArray(raw.networks)) return [];
  return raw.networks
    .map((network: RawRecord) => ({
      id: Number(network.id),
      name: String(network.name ?? ''),
      logoPath: (network.logo_path ?? null) as string | null,
      originCountry: (network.origin_country || null) as string | null,
    }))
    .filter((network: Network) => Number.isSafeInteger(network.id) && !!network.name)
    .slice(0, 10);
}

function normalizeDetail(raw: RawRecord, country: string = DEFAULT_COUNTRY_CODE): MovieDetail {
  const { cast, crew } = normalizeCast(raw.credits);
  const { providers, streamingLink } = normalizeProviders(raw['watch/providers'], country);

  return {
    ...normalizeSummary(raw),
    runtime: Number(raw.runtime ?? 0),
    tagline: raw.tagline || null,
    status: raw.status ?? 'Released',
    genres: Array.isArray(raw.genres) ? raw.genres.map((g: RawRecord) => ({ id: Number(g.id), name: g.name })) : [],
    budget: Number(raw.budget ?? 0),
    revenue: Number(raw.revenue ?? 0),
    productionCountries: normalizeCountries(raw),
    originCountry: normalizeOriginCountries(raw),
    collection: normalizeCollection(raw),
    cast,
    crew,
    productionCompanies: normalizeProductionCompanies(raw),
    similar: Array.isArray(raw.recommendations?.results)
      ? raw.recommendations.results.slice(0, 12).map(normalizeSummary)
      : Array.isArray(raw.similar?.results)
        ? raw.similar.results.slice(0, 12).map(normalizeSummary)
        : [],
    providers,
    streamingLink,
    homepage: readHttpsUrl(raw.homepage),
    wikidataId: (raw.external_ids?.wikidata_id || null) as string | null,
    trailerKey: Array.isArray(raw.videos?.results)
      ? readTrailerKey(raw.videos.results.find(
          (video: RawRecord) => video.site === 'YouTube' && video.type === 'Trailer'
        )?.key)
      : null,
  };
}

/* ------------------------------------------------------------------ */
/* Offline fallback                                                    */
/* ------------------------------------------------------------------ */

const fallbackMovies: MovieSummary[] = (catalogJson.movies as RawRecord[]).map(normalizeSummary);
const fallbackById = new Map(fallbackMovies.map((movie) => [movie.id, movie]));
const fallbackGenres: Genre[] = catalogJson.genres;
const genreById = new Map(fallbackGenres.map((genre) => [genre.id, genre.name]));
const sectionIds = catalogJson.sections;

const byIds = (ids: number[]) =>
  ids.map((id) => fallbackById.get(id)).filter((movie): movie is MovieSummary => !!movie);

export const fallbackHome: HomeFeed = {
  trending: byIds(sectionIds.trending),
  popular: byIds(sectionIds.popular),
  topRated: byIds(sectionIds.topRated),
  upcoming: byIds(sectionIds.upcoming),
  nowPlaying: byIds(sectionIds.nowPlaying),
  regional: [],
  country: DEFAULT_COUNTRY_CODE,
  genres: fallbackGenres,
  source: 'offline',
};

function fallbackDetail(id: number): MovieDetail | null {
  const movie = fallbackById.get(id);
  if (!movie) return null;
  return {
    ...movie,
    runtime: 0,
    tagline: null,
    status: 'Released',
    genres: movie.genreIds
      .map((genreId) => ({ id: genreId, name: genreById.get(genreId) ?? '' }))
      .filter((genre) => genre.name),
    budget: 0,
    revenue: 0,
    productionCountries: [],
    originCountry: [],
    collection: null,
    cast: [],
    crew: [],
    productionCompanies: [],
    similar: fallbackHome.popular.filter((item) => item.id !== id).slice(0, 10),
    providers: [],
    streamingLink: null,
    trailerKey: null,
  };
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

function settledMovies(result: PromiseSettledResult<RawRecord> | undefined): MovieSummary[] | null {
  if (!result || result.status !== 'fulfilled') return null;
  return Array.isArray(result.value?.results) ? result.value.results.map(normalizeSummary) : null;
}

function byReleaseDate(a: MovieSummary, b: MovieSummary) {
  return (a.releaseDate ?? '9999-12-31').localeCompare(b.releaseDate ?? '9999-12-31');
}

/** Regional theatrical releases, with a discover fallback for the now-playing strip. */
async function getNowPlayingMovies(region: string, signal: AbortSignal): Promise<MovieSummary[]> {
  try {
    const data = await tmdb<RawRecord>('/movie/now_playing', { region }, CACHE_TTL, signal);
    return readHomeMovies(data);
  } catch {
    // Fall through to the discover query below.
  }

  const data = await tmdb<RawRecord>('/discover/movie', {
    region,
    'release_date.gte': isoDaysAgo(35),
    'release_date.lte': isoDaysAgo(0),
    with_release_type: '2|3',
    sort_by: 'popularity.desc',
    include_adult: 'false',
  }, CACHE_TTL, signal);
  return readHomeMovies(data);
}

/**
 * Upcoming theatrical releases for a region. TMDB's `release_date` filters are
 * region-aware; `primary_release_date` only sees the worldwide premiere, which
 * hides films that reach India later.
 */
async function getUpcomingMovies(region: string, signal: AbortSignal): Promise<MovieSummary[]> {
  try {
    const data = await tmdb<RawRecord>('/discover/movie', {
      region,
      'release_date.gte': isoDaysAgo(-1),
      'release_date.lte': isoDaysAgo(-90),
      with_release_type: '2|3',
      sort_by: 'popularity.desc',
      include_adult: 'false',
    }, CACHE_TTL, signal);
    return readHomeMovies(data).sort(byReleaseDate);
  } catch {
    // Fall through to the dedicated upcoming endpoint.
  }

  const data = await tmdb<RawRecord>('/movie/upcoming', { region }, CACHE_TTL, signal);
  return readHomeMovies(data).sort(byReleaseDate);
}

/** Recent films from the viewer's own industry, so Home does not feel global-only. */
async function getRegionalSpotlight(region: string): Promise<MovieSummary[]> {
  const data = await tmdb<RawRecord>('/discover/movie', {
    region,
    with_origin_country: region,
    'primary_release_date.gte': isoDaysAgo(180),
    'primary_release_date.lte': isoDaysAgo(0),
    sort_by: 'popularity.desc',
    'vote_count.gte': 5,
    include_adult: 'false',
  });
  return readHomeMovies(data).slice(0, 20);
}

function readHomeMovies(data: RawRecord): MovieSummary[] {
  if (!Array.isArray(data?.results)) throw new Error('TMDB did not return a movie list');
  return data.results.map(normalizeSummary);
}

const regionalHomeCache = new Map<string, { movies: MovieSummary[]; fetchedAt: number }>();
const MAX_REGIONAL_HOME_AGE = 24 * 60 * 60 * 1000;

function regionalHomeSection(
  country: string,
  section: 'nowPlaying' | 'upcoming' | 'regional',
  result: PromiseSettledResult<MovieSummary[]>,
): { movies: MovieSummary[]; source: HomeSectionSource } {
  const key = `${country}:${section}`;
  if (result.status === 'fulfilled') {
    regionalHomeCache.set(key, { movies: result.value, fetchedAt: Date.now() });
    return { movies: result.value, source: { status: 'live' } };
  }
  const previous = regionalHomeCache.get(key);
  if (previous && Date.now() - previous.fetchedAt <= MAX_REGIONAL_HOME_AGE) {
    return { movies: previous.movies, source: { status: 'stale', fetchedAt: new Date(previous.fetchedAt).toISOString() } };
  }
  regionalHomeCache.delete(key);
  return { movies: [], source: { status: 'unavailable' } };
}

export async function getHomeFeed(country: string = DEFAULT_COUNTRY_CODE): Promise<HomeFeed> {
  const code = normalizeCountryCode(country) ?? DEFAULT_COUNTRY_CODE;
  const region = tmdbRegion(code);
  const releaseDeadline = AbortSignal.timeout(8500);

  const [trendingResult, popularResult, topRatedResult, nowPlayingResult,
    upcomingResult, genresResult, regionalResult] = await Promise.allSettled([
    tmdb<RawRecord>('/trending/movie/day'),
    tmdb<RawRecord>('/movie/popular'),
    tmdb<RawRecord>('/movie/top_rated'),
    getNowPlayingMovies(region, releaseDeadline),
    getUpcomingMovies(region, releaseDeadline),
    tmdb<RawRecord>('/genre/movie/list'),
    getRegionalSpotlight(region),
  ]);

  const trending = settledMovies(trendingResult);
  const popular = settledMovies(popularResult);
  const topRated = settledMovies(topRatedResult);
  const nowPlaying = regionalHomeSection(code, 'nowPlaying', nowPlayingResult);
  const upcoming = regionalHomeSection(code, 'upcoming', upcomingResult);
  const regional = regionalHomeSection(code, 'regional', regionalResult);
  const genres =
    genresResult.status === 'fulfilled' && Array.isArray(genresResult.value?.genres)
      ? genresResult.value.genres
      : null;
  const sections: NonNullable<HomeFeed['sections']> = {
    trending: { status: trending === null ? 'offline' : 'live' },
    popular: { status: popular === null ? 'offline' : 'live' },
    topRated: { status: topRated === null ? 'offline' : 'live' },
    nowPlaying: nowPlaying.source,
    upcoming: upcoming.source,
    regional: regional.source,
    genres: { status: genres === null ? 'offline' : 'live' },
  };

  return {
    trending: trending ?? fallbackHome.trending,
    popular: popular ?? fallbackHome.popular,
    topRated: topRated ?? fallbackHome.topRated,
    upcoming: upcoming.movies,
    nowPlaying: nowPlaying.movies,
    regional: regional.movies,
    country: code,
    genres: genres ?? fallbackGenres,
    source: Object.values(sections).some(({ status }) => status === 'live') ? 'tmdb' : 'offline',
    sections,
  };
}

export async function searchMulti(query: string, page = 1): Promise<{
  page: number; totalPages: number; totalResults: number; results: SearchItem[];
}> {
  const data = await tmdb<RawRecord>('/search/multi', {
    query: query.trim(), page, include_adult: 'false',
  });
  const results: SearchItem[] = [];
  for (const raw of (data.results ?? []) as RawRecord[]) {
    const kind: MediaKind | null =
      raw.media_type === 'movie' ? 'movie' : raw.media_type === 'tv' ? 'tv' : null;
    if (!kind) continue;
    results.push(normalizeSearchItem(raw, kind));
  }
  return {
    page: Number(data.page ?? page),
    totalPages: Number(data.total_pages ?? 1),
    totalResults: Number(data.total_results ?? 0),
    results,
  };
}

function normalizeSearchItem(raw: RawRecord, mediaType: MediaKind): SearchItem {
  return {
    id: Number(raw.id),
    mediaType,
    title: String(raw.title ?? raw.name ?? 'Untitled'),
    overview: String(raw.overview ?? ''),
    posterPath: (raw.poster_path ?? null) as string | null,
    releaseDate: (raw.release_date ?? raw.first_air_date ?? null) as string | null,
    voteAverage: Number(raw.vote_average ?? 0),
    voteCount: Number(raw.vote_count ?? 0),
    genreIds: Array.isArray(raw.genre_ids) ? raw.genre_ids.map(Number) : [],
    originalLanguage: String(raw.original_language ?? 'en'),
    popularity: Number(raw.popularity ?? 0),
  };
}

let searchCorpus: { at: number; items: SearchItem[] } | null = null;
let searchCorpusRequest: Promise<SearchItem[]> | null = null;
let searchCorpusFailedAt = 0;

/** Popular and acclaimed films and series, used only to recover typo'd searches. */
export function getSearchCorpus(): Promise<SearchItem[]> {
  if (searchCorpus && Date.now() - searchCorpus.at < 12 * 60 * 60 * 1000) {
    return Promise.resolve(searchCorpus.items);
  }
  if (searchCorpusRequest) return searchCorpusRequest;
  // Negative-cache failures briefly: during a TMDB outage the corpus never
  // populates, and without this every typo search re-fires ~18 requests.
  if (!searchCorpus && searchCorpusFailedAt && Date.now() - searchCorpusFailedAt < 60_000) {
    return Promise.resolve([]);
  }
  searchCorpusRequest = buildSearchCorpus()
    .then((items) => {
      if (!items.length) searchCorpusFailedAt = Date.now();
      return items;
    })
    .finally(() => {
      searchCorpusRequest = null;
    });
  return searchCorpusRequest;
}

async function buildSearchCorpus(): Promise<SearchItem[]> {
  const pages = [1, 2, 3, 4];
  const lists: { path: string; kind: MediaKind; params?: Record<string, string> }[] = [
    { path: '/trending/movie/week', kind: 'movie' },
    { path: '/trending/tv/week', kind: 'tv' },
  ];
  for (const page of pages) {
    lists.push(
      { path: '/movie/popular', kind: 'movie', params: { page: String(page) } },
      { path: '/movie/top_rated', kind: 'movie', params: { page: String(page) } },
      { path: '/tv/popular', kind: 'tv', params: { page: String(page) } },
      { path: '/tv/top_rated', kind: 'tv', params: { page: String(page) } }
    );
  }
  const requests = lists.map(({ path, kind, params }) =>
    tmdb<RawRecord>(path, params).then((data) =>
      ((data.results ?? []) as RawRecord[]).map((raw) => normalizeSearchItem(raw, kind))));
  const settled = await Promise.allSettled(requests);
  const unique = new Map<string, SearchItem>();
  for (const result of settled) {
    if (result.status !== 'fulfilled') continue;
    for (const item of result.value) {
      if (item.id && item.posterPath) unique.set(`${item.mediaType}:${item.id}`, item);
    }
  }
  const items = [...unique.values()];
  if (items.length) searchCorpus = { at: Date.now(), items };
  return items;
}

export async function searchMovies(query: string, page = 1, signal?: AbortSignal): Promise<SearchResults> {
  const clean = query.trim();
  if (!clean) {
    return {
      page: 1,
      totalPages: 1,
      totalResults: fallbackHome.trending.length,
      results: fallbackHome.trending,
      source: 'offline',
    };
  }

  try {
    const data = await tmdb<RawRecord>('/search/movie', { query: clean, page, include_adult: 'false' }, CACHE_TTL, signal);
    return {
      page: Number(data.page ?? page),
      totalPages: Number(data.total_pages ?? 1),
      totalResults: Number(data.total_results ?? 0),
      results: (data.results ?? []).map(normalizeSummary),
      source: 'tmdb',
    };
  } catch (error) {
    signal?.throwIfAborted();
    if (page > 1) throw error;
    const needle = clean.toLowerCase();
    const results = fallbackMovies.filter(
      (movie) =>
        movie.title.toLowerCase().includes(needle) ||
        movie.overview.toLowerCase().includes(needle)
    );
    return {
      page: 1,
      totalPages: 1,
      totalResults: results.length,
      results,
      source: 'offline',
    };
  }
}

export type DiscoverSort = 'popular' | 'top_rated' | 'newest';

export async function discoverMovies(
  genreId?: number,
  sort: DiscoverSort = 'popular',
  page = 1,
  providerId?: number,
  country: string = DEFAULT_COUNTRY_CODE
): Promise<SearchResults> {
  const sortBy =
    sort === 'top_rated'
      ? 'vote_average.desc'
      : sort === 'newest'
        ? 'primary_release_date.desc'
        : 'popularity.desc';
  const region = tmdbRegion(country);

  try {
    const data = await tmdb<RawRecord>('/discover/movie', {
      page,
      sort_by: sortBy,
      with_genres: genreId,
      region,
      with_watch_providers: providerId,
      watch_region: providerId ? region : undefined,
      'vote_count.gte': sort === 'top_rated' ? 200 : undefined,
      include_adult: 'false',
    });
    return {
      page: Number(data.page ?? page),
      totalPages: Number(data.total_pages ?? 1),
      totalResults: Number(data.total_results ?? 0),
      results: (data.results ?? []).map(normalizeSummary),
      source: 'tmdb',
    };
  } catch (error) {
    if (page > 1) throw error;
    let results = fallbackMovies;
    if (providerId) results = [];
    if (genreId) results = results.filter((movie) => movie.genreIds.includes(genreId));
    results =
      sort === 'top_rated'
        ? [...results].sort((a, b) => b.voteAverage - a.voteAverage)
        : sort === 'newest'
          ? [...results].sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? ''))
          : [...results].sort((a, b) => b.popularity - a.popularity);

    return {
      page: 1,
      totalPages: 1,
      totalResults: results.length,
      results,
      source: 'offline',
    };
  }
}

/* ------------------------------------------------------------------ */
/* Curated collections, interest windows and the release calendar      */
/* ------------------------------------------------------------------ */

function isoDaysAgo(days: number) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export async function getInterestCandidates(
  window: InterestWindow,
  country: string = DEFAULT_COUNTRY_CODE
): Promise<{
  movies: MovieSummary[];
  source: 'tmdb' | 'offline';
}> {
  try {
    if (window === 'week') {
      const data = await tmdb<RawRecord>('/trending/movie/week');
      return { movies: (data.results ?? []).map(normalizeSummary), source: 'tmdb' };
    }

    const days = window === 'month' ? 30 : window === 'quarter' ? 90 : window === 'year' ? 365 : 0;
    const params: Record<string, string | number> = {
      sort_by: 'popularity.desc',
      region: tmdbRegion(country),
      include_adult: 'false',
    };
    if (days) params['primary_release_date.gte'] = isoDaysAgo(days);
    if (window === 'all') params['vote_count.gte'] = 500;

    const pages = await Promise.all(
      [1, 2].map((page) => tmdb<RawRecord>('/discover/movie', { ...params, page }))
    );

    const seen = new Set<number>();
    const movies = pages
      .flatMap((page) => page.results ?? [])
      .map(normalizeSummary)
      .filter((movie) => {
        if (seen.has(movie.id)) return false;
        seen.add(movie.id);
        return true;
      });

    return { movies, source: 'tmdb' };
  } catch {
    return {
      movies: [...fallbackHome.trending, ...fallbackHome.popular].slice(0, 24),
      source: 'offline',
    };
  }
}

export async function getReleaseCalendar(
  from: string,
  to: string,
  country: string = DEFAULT_COUNTRY_CODE
): Promise<{ items: MovieSummary[]; source: 'tmdb' | 'offline' }> {
  const region = tmdbRegion(country);
  try {
    const pages = await Promise.allSettled(
      [1, 2, 3].map((page) =>
        tmdb<RawRecord>('/discover/movie', {
          sort_by: 'popularity.desc',
          // `release_date` is the region-specific date. `primary_release_date`
          // is the worldwide premiere and drops films that reach this region
          // later — the bug behind empty location-based upcoming lists.
          'release_date.gte': from,
          'release_date.lte': to,
          with_release_type: '2|3',
          region,
          include_adult: 'false',
          page,
        })
      )
    );

    const seen = new Set<number>();
    const items = pages
      .flatMap((page) => (page.status === 'fulfilled' ? page.value.results ?? [] : []))
      .map(normalizeSummary)
      .filter(
        (movie) =>
          !!movie.releaseDate && movie.releaseDate >= from && movie.releaseDate <= to
      )
      .filter((movie) => {
        if (seen.has(movie.id)) return false;
        seen.add(movie.id);
        return true;
      });

    if (!items.length && pages.every((page) => page.status === 'rejected')) {
      throw new Error('The release calendar is unavailable');
    }

    return { items, source: 'tmdb' };
  } catch {
    return {
      items: fallbackMovies.filter(
        (movie) =>
          !!movie.releaseDate && movie.releaseDate >= from && movie.releaseDate <= to
      ),
      source: 'offline',
    };
  }
}

export async function findMovies(
  params: Record<string, string | number | undefined>,
  page = 1,
  country: string = DEFAULT_COUNTRY_CODE
): Promise<SearchResults> {
  const region = tmdbRegion(country);
  try {
    const data = await tmdb<RawRecord>('/discover/movie', {
      include_adult: 'false',
      region,
      ...params,
      page,
    });
    return {
      page: Number(data.page ?? page),
      totalPages: Number(data.total_pages ?? 1),
      totalResults: Number(data.total_results ?? 0),
      results: (data.results ?? []).map(normalizeSummary),
      source: 'tmdb',
    };
  } catch (error) {
    if (page > 1) throw error;
    const genreIds = String(params.with_genres ?? '')
      .split('|')
      .map(Number)
      .filter(Boolean);
    let results = [...fallbackMovies];
    if (genreIds.length) {
      results = results.filter((movie) =>
        genreIds.some((genreId) => movie.genreIds.includes(genreId))
      );
    }
    const sortBy = String(params.sort_by ?? 'popularity.desc');
    results.sort((a, b) =>
      sortBy.startsWith('vote_average')
        ? b.voteAverage - a.voteAverage
        : b.popularity - a.popularity
    );
    return {
      page: 1,
      totalPages: 1,
      totalResults: results.length,
      results: results.slice(0, 40),
      source: 'offline',
    };
  }
}

export async function getMovieDetail(
  id: number,
  country: string = DEFAULT_COUNTRY_CODE
): Promise<MovieDetail | null> {
  try {
    const raw = await tmdb<RawRecord>(`/movie/${id}`, {
      append_to_response: 'credits,recommendations,similar,watch/providers,videos,external_ids',
    });
    return normalizeDetail(raw, country);
  } catch (error) {
    // Only a confirmed upstream 404 means the movie does not exist. Outages
    // bubble up as UpstreamError so routes return 503 instead of a false 404.
    if (isUpstreamNotFound(error)) return fallbackDetail(id);
    throw error;
  }
}

export { normalizeSummary };

export async function discoverMoviePool(
  params: Record<string, string | number | undefined>,
  page = 1,
  country: string = DEFAULT_COUNTRY_CODE,
  signal?: AbortSignal,
): Promise<MovieSummary[]> {
  const data = await tmdb<RawRecord>('/discover/movie', {
    include_adult: 'false',
    region: tmdbRegion(country),
    ...params,
    page,
  }, MOVIE_POOL_TTL, signal);
  return ((data.results ?? []) as RawRecord[]).map(normalizeSummary);
}

export async function getTrendingMoviePool(signal?: AbortSignal): Promise<MovieSummary[]> {
  const data = await tmdb<RawRecord>('/trending/movie/week', {}, CACHE_TTL, signal);
  return ((data.results ?? []) as RawRecord[]).map(normalizeSummary);
}

/** Shared per-title pool: one cached TMDB read serves every user who liked the film. */
export async function getMovieRecommendationPool(id: number, signal?: AbortSignal): Promise<MovieSummary[]> {
  const data = await tmdb<RawRecord>(`/movie/${id}/recommendations`, {}, MOVIE_POOL_TTL, signal);
  return ((data.results ?? []) as RawRecord[]).map(normalizeSummary);
}

export async function getMovieSummary(id: number, signal?: AbortSignal) {
  const raw = await tmdb<RawRecord>(`/movie/${id}`, {}, MOVIE_POOL_TTL, signal);
  const movie = normalizeSummary(raw);
  if (!movie.originCountry?.length && Array.isArray(raw.production_countries)) {
    movie.originCountry = normalizeCountries(raw).map((country) => country.code);
  }
  return movie;
}

/**
 * Resolve the canonical title/poster/release date and movie runtime for a
 * catalog id. Returns null when TMDB cannot be read (caller keeps safe
 * server-side fallbacks; runtime stays unset rather than trusting the client).
 */
export async function resolveCatalogTitle(
  mediaType: 'movie' | 'tv',
  id: number,
): Promise<{
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  runtime: number | null;
} | null> {
  try {
    if (mediaType === 'tv') {
      const show = await getShow(id);
      if (!show?.title) return null;
      return {
        title: show.title,
        posterPath: show.posterPath ?? null,
        releaseDate: show.releaseDate ?? show.firstAirDate ?? null,
        runtime: null,
      };
    }
    const raw = await tmdb<RawRecord>(`/movie/${id}`, {}, MOVIE_POOL_TTL);
    const movie = normalizeSummary(raw);
    if (!movie?.title) return null;
    const runtime = Number(raw.runtime ?? 0);
    return {
      title: movie.title,
      posterPath: movie.posterPath ?? null,
      releaseDate: movie.releaseDate ?? null,
      runtime: Number.isFinite(runtime) && runtime > 0 ? Math.round(runtime) : null,
    };
  } catch {
    return null;
  }
}

export async function getMovieRuntime(id: number): Promise<number | null> {
  try {
    const raw = await tmdb<RawRecord>(`/movie/${id}`, {}, 24 * 60 * 60 * 1000);
    const runtime = Number(raw.runtime ?? 0);
    return Number.isFinite(runtime) && runtime > 0 ? Math.round(runtime) : null;
  } catch {
    return null;
  }
}

function normalizePersonCredit(
  raw: RawRecord,
  kind: 'cast' | 'crew',
  mediaType: 'movie' | 'tv'
): PersonCredit {
  const summary = normalizeSummary(raw);
  return {
    ...summary,
    mediaType,
    // TV credits carry name/first_air_date instead of title/release_date.
    title: summary.title !== 'Untitled' ? summary.title : String(raw.name ?? raw.title ?? 'Untitled'),
    releaseDate: summary.releaseDate ?? raw.first_air_date ?? null,
    character: kind === 'cast' ? raw.character || null : null,
    job: kind === 'crew' ? raw.job || null : null,
    department: kind === 'cast' ? 'Acting' : raw.department || null,
  };
}

export async function searchPeople(query: string, signal?: AbortSignal): Promise<PersonSearchResult[]> {
  const clean = query.trim();
  if (!clean) return [];
  const data = await tmdb<RawRecord>('/search/person', {
    query: clean,
    include_adult: 'false',
  }, CACHE_TTL, signal);
  return ((data.results ?? []) as RawRecord[])
    .slice(0, 14)
    .map((person) => ({
      id: Number(person.id),
      name: person.name ?? '',
      profilePath: person.profile_path ?? null,
      knownForDepartment: person.known_for_department ?? null,
      knownFor: (Array.isArray(person.known_for) ? person.known_for : [])
        .map((item: RawRecord) => item.title ?? item.name)
        .filter(Boolean)
        .slice(0, 2),
    }))
    .filter((person) => Number.isSafeInteger(person.id) && !!person.name)
    .sort(
      (a, b) =>
        Number(b.knownForDepartment === 'Directing') -
        Number(a.knownForDepartment === 'Directing')
    );
}

export async function getPerson(id: number): Promise<PersonDetail | null> {
  try {
    const raw = await tmdb<RawRecord>(`/person/${id}`, {
      append_to_response: 'movie_credits,tv_credits',
    });

    // Merge filmography across movies AND series. Movie/TV ids overlap
    // numerically, so the dedupe key must include the media type.
    const byCredit = new Map<string, PersonCredit>();
    const addCredits = (section: RawRecord | undefined, mediaType: 'movie' | 'tv') => {
      const cast = Array.isArray(section?.cast) ? section.cast : [];
      const crew = Array.isArray(section?.crew) ? section.crew : [];
      for (const credit of cast) {
        const normalized = normalizePersonCredit(credit, 'cast', mediaType);
        const key = `${mediaType}:${normalized.id}`;
        if (!Number.isSafeInteger(normalized.id) || byCredit.has(key)) continue;
        byCredit.set(key, normalized);
      }
      for (const credit of crew) {
        const normalized = normalizePersonCredit(credit, 'crew', mediaType);
        const key = `${mediaType}:${normalized.id}`;
        if (!Number.isSafeInteger(normalized.id) || byCredit.has(key)) continue;
        byCredit.set(key, normalized);
      }
    };
    addCredits(raw.movie_credits, 'movie');
    addCredits(raw.tv_credits, 'tv');

    const credits = [...byCredit.values()].sort((a, b) => {
      const left = a.releaseDate ?? '';
      const right = b.releaseDate ?? '';
      if (!left && !right) return b.popularity - a.popularity;
      if (!left) return 1;
      if (!right) return -1;
      return right.localeCompare(left);
    });

    return {
      id: Number(raw.id ?? id),
      name: raw.name ?? 'Unknown person',
      biography: raw.biography ?? '',
      birthday: raw.birthday || null,
      deathday: raw.deathday || null,
      placeOfBirth: raw.place_of_birth || null,
      profilePath: raw.profile_path ?? null,
      knownForDepartment: raw.known_for_department || null,
      homepage: readHttpsUrl(raw.homepage),
      alsoKnownAs: Array.isArray(raw.also_known_as) ? raw.also_known_as.slice(0, 6) : [],
      credits,
    };
  } catch (error) {
    if (isUpstreamNotFound(error)) return null;
    throw error;
  }
}

export async function getCompany(id: number): Promise<CompanyDetail | null> {
  try {
    const [company, films] = await Promise.all([
      tmdb<RawRecord>(`/company/${id}`),
      tmdb<RawRecord>('/discover/movie', {
        with_companies: id,
        sort_by: 'popularity.desc',
        include_adult: 'false',
        'vote_count.gte': 5,
      }),
    ]);

    return {
      id: Number(company.id ?? id),
      name: company.name ?? 'Production company',
      description: company.description ?? '',
      headquarters: company.headquarters || null,
      homepage: readHttpsUrl(company.homepage),
      originCountry: company.origin_country || null,
      logoPath: company.logo_path ?? null,
      movies: (films.results ?? []).map(normalizeSummary).slice(0, 24),
    };
  } catch (error) {
    if (isUpstreamNotFound(error)) return null;
    throw error;
  }
}

/** The films of a TMDB collection (a franchise such as a trilogy), in release order. */
export async function getFilmSeries(id: number) {
  try {
    const raw = await tmdb<RawRecord>(`/collection/${id}`);
    const parts: RawRecord[] = Array.isArray(raw.parts) ? raw.parts : [];
    return {
      name: String(raw.name ?? 'Collection'),
      overview: String(raw.overview ?? ''),
      // Announced films have no date yet, so they close the list.
      movies: parts.map(normalizeSummary).sort((a, b) =>
        (a.releaseDate || '9999').localeCompare(b.releaseDate || '9999')),
    };
  } catch (error) {
    if (isUpstreamNotFound(error)) return null;
    throw error;
  }
}

export async function getShows(
  query: string,
  provider?: number,
  country: string = DEFAULT_COUNTRY_CODE
) {
  const path = query ? '/search/tv' : provider ? '/discover/tv' : '/trending/tv/week';
  const data = await tmdb<RawRecord>(path, {
    query, include_adult: 'false', watch_region: provider ? tmdbRegion(country) : undefined,
    with_watch_providers: provider, sort_by: provider ? 'popularity.desc' : undefined,
  });
  return (data.results as RawRecord[]).map(normalizeShow);
}

export type TmdbWatchProvider = {
  id: number;
  name: string;
  logoPath: string | null;
  displayPriority: number;
};

/** Streaming services TMDB knows about for a country, most prominent first. */
export async function getWatchProviderList(
  country: string = DEFAULT_COUNTRY_CODE
): Promise<TmdbWatchProvider[]> {
  const watchRegion = tmdbRegion(country);
  const data = await tmdb<RawRecord>(
    '/watch/providers/movie',
    { watch_region: watchRegion },
    24 * 60 * 60 * 1000
  );
  return (Array.isArray(data.results) ? data.results : [])
    .map((provider: RawRecord) => {
      const priorities =
        provider.display_priorities && typeof provider.display_priorities === 'object'
          ? (provider.display_priorities as Record<string, unknown>)[watchRegion]
          : undefined;
      return {
        id: Number(provider.provider_id),
        name: String(provider.provider_name ?? ''),
        logoPath: (provider.logo_path ?? null) as string | null,
        displayPriority: Number(priorities ?? provider.display_priority ?? 999),
      };
    })
    .filter((provider) => Number.isSafeInteger(provider.id) && !!provider.name)
    .sort((a, b) => a.displayPriority - b.displayPriority);
}

function normalizeShow(raw: RawRecord) {
  return {
    id: Number(raw.id),
    title: String(raw.name ?? raw.original_name ?? ''),
    overview: String(raw.overview ?? ''),
    posterPath: (raw.poster_path ?? null) as string | null,
    releaseDate: (raw.first_air_date || null) as string | null,
  };
}

export async function getShow(id: number, country: string = DEFAULT_COUNTRY_CODE) {
  try {
  const raw = await tmdb<RawRecord>(`/tv/${id}`, {
    append_to_response: 'credits,watch/providers,videos,recommendations,similar,external_ids',
  }, MOVIE_POOL_TTL);
  const { cast, crew } = normalizeCast(raw.credits);
  const { providers, streamingLink } = normalizeProviders(raw['watch/providers'], country);
  const listedRunTimes = Array.isArray(raw.episode_run_time)
    ? raw.episode_run_time.map(Number).filter((minutes: number) => minutes > 0)
    : [];
  const episodeRuntime =
    Number(raw.last_episode_to_air?.runtime ?? raw.next_episode_to_air?.runtime ?? 0) || 0;
  const runTimes = listedRunTimes.length
    ? listedRunTimes
    : episodeRuntime
      ? [episodeRuntime]
      : [];
  return {
    ...normalizeShow(raw),
    overview: String(raw.overview ?? ''),
    backdropPath: (raw.backdrop_path ?? null) as string | null,
    voteAverage: Number(raw.vote_average ?? 0),
    voteCount: Number(raw.vote_count ?? 0),
    popularity: Number(raw.popularity ?? 0),
    tagline: raw.tagline || null,
    status: String(raw.status ?? 'Returning Series'),
    runtime: runTimes[0] ?? 0,
    firstAirDate: (raw.first_air_date || null) as string | null,
    lastAirDate: (raw.last_air_date || null) as string | null,
    lastEpisodeToAir: normalizeEpisodeInfo(raw.last_episode_to_air),
    nextEpisodeToAir: normalizeEpisodeInfo(raw.next_episode_to_air),
    numberOfSeasons: Number(raw.number_of_seasons ?? 0),
    numberOfEpisodes: Number(raw.number_of_episodes ?? 0),
    episodeRunTime: runTimes,
    inProduction: !!raw.in_production,
    networks: normalizeNetworks(raw),
    originCountry: normalizeOriginCountries(raw),
    productionCountries: normalizeCountries(raw),
    genres: (raw.genres ?? []) as Genre[],
    seasons: ((raw.seasons ?? []) as RawRecord[]).map((season) => ({
      number: Number(season.season_number), title: String(season.name),
      count: Number(season.episode_count), airDate: (season.air_date || null) as string | null,
      posterPath: (season.poster_path || null) as string | null,
    })),
    cast,
    crew,
    creators: ((raw.created_by ?? []) as RawRecord[]).slice(0, 4).map((person) => ({
      id: Number(person.id),
      name: String(person.name ?? ''),
      profilePath: (person.profile_path ?? null) as string | null,
    })),
    productionCompanies: normalizeProductionCompanies(raw),
    providers,
    streamingLink,
    homepage: readHttpsUrl(raw.homepage),
    wikidataId: (raw.external_ids?.wikidata_id || null) as string | null,
    trailerKey: Array.isArray(raw.videos?.results)
      ? readTrailerKey(raw.videos.results.find(
          (video: RawRecord) => video.site === 'YouTube' && video.type === 'Trailer'
        )?.key)
      : null,
    similar: Array.isArray(raw.recommendations?.results)
      ? raw.recommendations.results.slice(0, 12).map(normalizeShow)
      : Array.isArray(raw.similar?.results)
        ? raw.similar.results.slice(0, 12).map(normalizeShow)
        : [],
  };
  } catch (error) {
    // Only a confirmed upstream 404 means the series does not exist; outages
    // throw so routes return a retryable 503 rather than a false 404/503 mix.
    if (isUpstreamNotFound(error)) return null;
    throw error;
  }
}

/**
 * Season episodes, or null when the series/season does not exist (TMDB 404).
 * Outages throw UpstreamError. Callers must not conflate null with a
 * genuinely empty season or with an upstream failure.
 */
export async function getSeason(id: number, season: number) {
  try {
    const raw = await tmdb<RawRecord>(`/tv/${id}/season/${season}`, {}, MOVIE_POOL_TTL);
    return ((raw.episodes ?? []) as RawRecord[]).map((episode) => ({
      number: Number(episode.episode_number), title: String(episode.name),
      airDate: (episode.air_date || null) as string | null,
      runtime: Number(episode.runtime ?? 0) || null,
    }));
  } catch (error) {
    if (isUpstreamNotFound(error)) return null;
    throw error;
  }
}

type ReleaseShowSeason = {
  number: number;
  title: string;
  airDate: string | null;
  posterPath: string | null;
};

type ReleaseShow = {
  id: number;
  title: string;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  voteAverage: number;
  voteCount: number;
  popularity: number;
  originalLanguage: string;
  originCountry: string[];
  status: string;
  seasons: ReleaseShowSeason[];
  lastEpisodeToAir: EpisodeInfo | null;
  nextEpisodeToAir: EpisodeInfo | null;
};

function normalizeReleaseShow(raw: RawRecord): ReleaseShow {
  return {
    id: Number(raw.id),
    title: String(raw.name ?? raw.original_name ?? ''),
    overview: String(raw.overview ?? ''),
    posterPath: (raw.poster_path ?? null) as string | null,
    backdropPath: (raw.backdrop_path ?? null) as string | null,
    voteAverage: Number(raw.vote_average ?? 0),
    voteCount: Number(raw.vote_count ?? 0),
    popularity: Number(raw.popularity ?? 0),
    originalLanguage: String(raw.original_language ?? 'en'),
    originCountry: normalizeOriginCountries(raw),
    status: String(raw.status ?? ''),
    seasons: ((raw.seasons ?? []) as RawRecord[])
      .map((season) => ({
        number: Number(season.season_number),
        title: String(season.name ?? ''),
        airDate: (season.air_date || null) as string | null,
        posterPath: (season.poster_path || null) as string | null,
      }))
      .filter((season) => season.number > 0),
    lastEpisodeToAir: normalizeEpisodeInfo(raw.last_episode_to_air),
    nextEpisodeToAir: normalizeEpisodeInfo(raw.next_episode_to_air),
  };
}

/** Lightweight series read for release windows; the full detail payload is unnecessary here. */
async function getReleaseShow(id: number): Promise<ReleaseShow | null> {
  try {
    const raw = await tmdb<RawRecord>(`/tv/${id}`, {}, MOVIE_POOL_TTL);
    return normalizeReleaseShow(raw);
  } catch {
    return null;
  }
}

/**
 * Series worth checking for a new season or episode. Local hits come first so
 * an Indian viewer sees an Indian season premiere before a global one.
 */
async function getTvCandidateIds(country: string): Promise<number[]> {
  const code = normalizeCountryCode(country) ?? DEFAULT_COUNTRY_CODE;
  const origin = tmdbRegion(code);
  const [local, trending, premieres, onAir] = await Promise.allSettled([
    tmdb<RawRecord>('/discover/tv', {
      with_origin_country: origin,
      sort_by: 'popularity.desc',
      include_adult: 'false',
    }),
    tmdb<RawRecord>('/trending/tv/week'),
    tmdb<RawRecord>('/discover/tv', {
      sort_by: 'first_air_date.desc',
      'first_air_date.gte': isoDaysAgo(21),
      'first_air_date.lte': isoDaysAgo(-14),
      include_adult: 'false',
    }),
    tmdb<RawRecord>('/tv/on_the_air'),
  ]);

  const results = [local, trending, premieres, onAir];
  const rejected = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
  if (rejected.length === results.length) {
    const reason = rejected[0]?.reason;
    if (reason instanceof UpstreamError) throw reason;
    throw new UpstreamError('tmdb', 'TMDB TV release requests failed', undefined, { cause: reason });
  }

  const ids: number[] = [];
  const seen = new Set<number>();
  const add = (result: PromiseSettledResult<RawRecord>, limit: number) => {
    if (result.status !== 'fulfilled') return;
    for (const row of ((result.value.results ?? []) as RawRecord[]).slice(0, limit)) {
      const id = Number(row.id);
      if (!Number.isSafeInteger(id) || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
  };

  add(local, 16);
  add(trending, 10);
  add(premieres, 8);
  add(onAir, 4);
  return ids.slice(0, 38);
}

const RELEASE_KIND_WEIGHT: Record<NewTvRelease['kind'], number> = {
  'series-premiere': 4,
  'season-premiere': 3.5,
  'new-episode': 2,
  'upcoming-episode': 1.2,
};

/**
 * Keep the detail fan-out under the TMDB per-second budget. The whole batch
 * is cached for an hour afterwards, so cold-start latency is the only cost.
 */
async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  work: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        results[index] = await work(items[index]);
      }
    }
  );
  await Promise.all(workers);
  return results;
}

/**
 * "New seasons & episodes" for Home. Season premieres outrank regular
 * episodes, and local series get a nudge so Home stays relevant to the
 * viewer's country.
 */
export async function getNewTvReleases(
  country: string = DEFAULT_COUNTRY_CODE,
  limit = 14
): Promise<NewTvRelease[]> {
  const code = normalizeCountryCode(country) ?? DEFAULT_COUNTRY_CODE;
  const localCodes = new Set([code, tmdbRegion(code)]);
  const today = isoDaysAgo(0);
  const ids = await getTvCandidateIds(code);
  const shows = await mapWithConcurrency(ids, 8, getReleaseShow);

  const scored: { release: NewTvRelease; score: number }[] = [];
  for (const show of shows) {
    if (!show) continue;
    const pick = pickTvRelease({
      seasons: show.seasons,
      lastEpisodeToAir: show.lastEpisodeToAir,
      nextEpisodeToAir: show.nextEpisodeToAir,
      today,
    });
    if (!pick) continue;

    const local = show.originCountry.some((origin) => localCodes.has(origin));
    const offset = daysFromToday(pick.airDate, today);
    const freshness = Math.max(0, 1 - Math.abs(offset) / 21);
    const score =
      RELEASE_KIND_WEIGHT[pick.kind]
      + (local ? 1.5 : 0)
      + freshness
      + Math.log10(show.popularity + 1) / 5;

    scored.push({
      release: {
        id: show.id,
        title: show.title,
        overview: show.overview,
        posterPath: show.posterPath,
        backdropPath: show.backdropPath,
        releaseDate: pick.airDate,
        voteAverage: show.voteAverage,
        voteCount: show.voteCount,
        popularity: show.popularity,
        originalLanguage: show.originalLanguage,
        originCountry: show.originCountry,
        seasonNumber: pick.seasonNumber,
        seasonTitle: pick.seasonTitle,
        episodeNumber: pick.episodeNumber,
        episodeTitle: pick.episodeTitle,
        kind: pick.kind,
      },
      score,
    });
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ release }) => release);
}

export async function getSeasonReleases(
  from: string,
  to: string,
  country: string = DEFAULT_COUNTRY_CODE
) {
  const ids = await getTvCandidateIds(country);
  const shows = await mapWithConcurrency(ids, 8, getReleaseShow);
  const seen = new Set<string>();
  const items: {
    id: number;
    season: number;
    title: string;
    posterPath: string | null;
    releaseDate: string | null;
    voteAverage: number;
    popularity: number;
  }[] = [];

  const push = (
    show: ReleaseShow,
    season: ReleaseShowSeason,
    releaseDate: string | null
  ) => {
    const key = `${show.id}:${season.number}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({
      id: show.id,
      season: season.number,
      title: `${show.title} · ${season.title}`,
      posterPath: season.posterPath ?? show.posterPath,
      releaseDate,
      voteAverage: show.voteAverage,
      popularity: show.popularity,
    });
  };

  for (const show of shows) {
    if (!show) continue;

    const dated = show.seasons.filter(
      (season) => !!season.airDate && season.airDate >= from && season.airDate <= to
    );
    dated.forEach((season) => push(show, season, season.airDate));

    // Keep undated upcoming seasons available to the calendar's "Announced" tab.
    if (!dated.length && !['Ended', 'Canceled'].includes(show.status)) {
      const latest = [...show.seasons].sort((a, b) => b.number - a.number)[0];
      if (latest && !latest.airDate) push(show, latest, null);
    }
  }

  return items.sort((a, b) => {
    if (a.releaseDate && b.releaseDate) {
      return a.releaseDate.localeCompare(b.releaseDate) || b.popularity - a.popularity;
    }
    if (a.releaseDate) return -1;
    if (b.releaseDate) return 1;
    return b.popularity - a.popularity;
  });
}
