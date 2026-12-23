import { getRedis, redisKey } from '@/lib/redis';
import type { MediaKind, WatchProvider } from '@/types/movie';

/**
 * TMDB lists the services a title is on without a link to it there. Two places
 * do have one: the title's TMDB homepage, which for originals is often its page
 * on the service, and Wikidata, which records services' own ids for titles.
 */
type Service = {
  /** Matches a TMDB provider name. */
  name: RegExp;
  /** A homepage that is this title's page on the service. */
  page: RegExp;
  wikidata?: Partial<Record<MediaKind, { property: string; id: RegExp; url: string }>>;
};

const NETFLIX = { property: 'P1874', id: /^\d+$/, url: 'https://www.netflix.com/title/' };

// First match wins: "Apple TV Amazon Channel" is watched on Prime Video.
// Wikidata's Prime Video ids are left out; they are for the US store only.
const SERVICES: Service[] = [
  { name: /amazon|prime video/i, page: /^https:\/\/(www\.)?primevideo\.com\/.*detail\/\w+/ },
  {
    name: /netflix/i,
    page: /^https:\/\/(www\.)?netflix\.com\/([\w-]+\/)?title\/\d+/,
    wikidata: { movie: NETFLIX, tv: NETFLIX },
  },
  {
    name: /apple tv/i,
    page: /^https:\/\/tv\.apple\.com\/([\w-]+\/)?(movie|show)\/./,
    wikidata: {
      movie: { property: 'P9586', id: /^umc\.cmc\.\w+$/, url: 'https://tv.apple.com/movie/' },
      tv: { property: 'P9751', id: /^umc\.cmc\.\w+$/, url: 'https://tv.apple.com/show/' },
    },
  },
  {
    name: /crunchyroll/i,
    page: /^https:\/\/(www\.)?crunchyroll\.com\/series\/\w+/,
    wikidata: { tv: { property: 'P11330', id: /^\w+$/, url: 'https://www.crunchyroll.com/series/' } },
  },
  {
    name: /mubi/i,
    page: /^https:\/\/(www\.)?mubi\.com\/.*films\/./,
    wikidata: { movie: { property: 'P7299', id: /^\d+$/, url: 'https://mubi.com/films/' } },
  },
  { name: /hotstar/i, page: /^https:\/\/(www\.)?hotstar\.com\/.*\d{6,}/ },
  { name: /zee5/i, page: /^https:\/\/(www\.)?zee5\.com\/.*\/details\/./ },
  { name: /sony ?liv/i, page: /^https:\/\/(www\.)?sonyliv\.com\/(shows|movies)\/./ },
];

const PROPERTIES = [...new Set(SERVICES.flatMap(({ wikidata }) =>
  Object.values(wikidata ?? {}).map((source) => source.property)))];

type Ids = Record<string, string>;

/** A title page waits at most this long; links are an extra, not its content. */
const LOOKUP_TIMEOUT = 1500;
const FOUND_TTL = 7 * 24 * 60 * 60_000;
const FAILED_TTL = 5 * 60_000;
const cache = new Map<string, { until: number; ids: Promise<Ids> }>();

async function fetchIds(entity: string): Promise<Ids> {
  const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&props=claims&format=json&ids=${entity}`;
  const response = await fetch(url, {
    headers: { 'User-Agent': 'StreamingLinkLookup/1.0' },
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT),
  });
  if (!response.ok) throw new Error(`Wikidata ${response.status}`);
  const claims = (await response.json())?.entities?.[entity]?.claims ?? {};
  const ids: Ids = {};
  for (const property of PROPERTIES) {
    const listed: { rank?: string; mainsnak?: { datavalue?: { value?: unknown } } }[] = claims[property] ?? [];
    const preferred = listed.filter((claim) => claim.rank === 'preferred');
    const usable = preferred.length ? preferred : listed.filter((claim) => claim.rank !== 'deprecated');
    const value = usable[0]?.mainsnak?.datavalue?.value;
    // Several ids mean regional or partial entries, and no way to tell which.
    if (usable.length === 1 && typeof value === 'string') ids[property] = value;
  }
  return ids;
}

async function loadIds(entity: string): Promise<Ids> {
  const redis = getRedis();
  const key = redisKey(`streaming-ids:v1:${entity}`);
  const shared = await redis?.get<Ids>(key).catch(() => null);
  if (shared) return shared;
  const ids = await fetchIds(entity);
  void redis?.set(key, ids, { ex: FOUND_TTL / 1000 }).catch(() => undefined);
  return ids;
}

function getIds(entity: string): Promise<Ids> {
  const hit = cache.get(entity);
  if (hit && hit.until > Date.now()) return hit.ids;
  const entry = { until: Date.now() + FOUND_TTL, ids: Promise.resolve<Ids>({}) };
  entry.ids = loadIds(entity).catch(() => {
    entry.until = Date.now() + FAILED_TTL;
    return {};
  });
  cache.delete(entity);
  cache.set(entity, entry);
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  return entry.ids;
}

/** Adds `url` to each provider whose own page for the title is known. */
export async function withDirectLinks<T extends {
  providers: WatchProvider[];
  homepage?: string | null;
  wikidataId?: string | null;
}>(detail: T, mediaType: MediaKind) {
  const { homepage, wikidataId, providers, ...rest } = detail;
  const matched = providers.map((provider) => {
    const service = SERVICES.find(({ name }) => name.test(provider.name));
    const url = homepage && service?.page.test(homepage) ? homepage : undefined;
    return { provider, url, source: service?.wikidata?.[mediaType] };
  });
  const needsLookup = matched.some(({ url, source }) => !url && source);
  const ids = needsLookup && wikidataId && /^Q\d+$/.test(wikidataId) ? await getIds(wikidataId) : {};

  return {
    ...rest,
    providers: matched.map(({ provider, url, source }): WatchProvider => {
      const id = source && ids[source.property];
      const direct = url ?? (id && source.id.test(id) ? source.url + id : undefined);
      return direct ? { ...provider, url: direct } : provider;
    }),
  };
}
