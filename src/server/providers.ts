import {
  DEFAULT_COUNTRY_CODE,
  countryLabel,
  normalizeCountryCode,
} from '@/constants/countries';
import {
  OTT_PROVIDERS,
  getOttProvider,
  type OttProvider,
} from '@/constants/providers';
import { getWatchProviderList, type TmdbWatchProvider } from '@/server/tmdb';

export type CountryProviders = {
  country: string;
  countryName: string;
  providers: OttProvider[];
  source: 'tmdb' | 'curated';
};

const SUCCESS_TTL = 24 * 60 * 60 * 1000;
const FALLBACK_TTL = 5 * 60 * 1000;
const cache = new Map<string, { at: number; ttl: number; value: CountryProviders }>();

function shortName(name: string) {
  const words = name.trim().split(/\s+/);
  return words.length > 2 ? words.slice(0, 2).join(' ') : name;
}

function toOttProvider(provider: TmdbWatchProvider): OttProvider {
  const curated = getOttProvider(provider.id);
  if (curated) {
    return {
      ...curated,
      name: provider.name || curated.name,
      logoPath: provider.logoPath ?? curated.logoPath,
    };
  }
  return {
    id: provider.id,
    name: provider.name,
    shortName: shortName(provider.name),
    logoPath: provider.logoPath,
    color: '#3A3A46',
  };
}

/** Majors in the order people expect, then the rest by TMDB prominence. */
function orderProviders(list: TmdbWatchProvider[]): TmdbWatchProvider[] {
  const curatedOrder = new Map(OTT_PROVIDERS.map((provider, index) => [provider.id, index]));
  return [...list].sort((a, b) => {
    const aRank = curatedOrder.get(a.id);
    const bRank = curatedOrder.get(b.id);
    if (aRank !== undefined && bRank !== undefined) return aRank - bRank;
    if (aRank !== undefined) return -1;
    if (bRank !== undefined) return 1;
    return a.displayPriority - b.displayPriority;
  });
}

/**
 * Streaming services available in a country. Falls back to the curated India
 * list only when TMDB cannot be reached, so the home rail keeps working offline.
 */
export async function getCountryProviders(country: string): Promise<CountryProviders> {
  const normalized = normalizeCountryCode(country) ?? DEFAULT_COUNTRY_CODE;
  const hit = cache.get(normalized);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value;

  try {
    const list = await getWatchProviderList(normalized);
    if (list.length) {
      const seen = new Set<string>();
      const providers = orderProviders(list)
        .map(toOttProvider)
        .filter((provider) => {
          const key = provider.shortName.trim().toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .slice(0, 16);
      const value: CountryProviders = {
        country: normalized,
        countryName: countryLabel(normalized),
        providers,
        source: 'tmdb',
      };
      cache.set(normalized, { at: Date.now(), ttl: SUCCESS_TTL, value });
      return value;
    }
  } catch {
    // Fall through to the bundled list.
  }

  const value: CountryProviders = {
    country: normalized,
    countryName: countryLabel(normalized),
    providers: normalized === DEFAULT_COUNTRY_CODE ? OTT_PROVIDERS : [],
    source: 'curated',
  };
  cache.set(normalized, { at: Date.now(), ttl: FALLBACK_TTL, value });
  return value;
}

export async function isCountryProvider(providerId: number, country: string) {
  const { providers } = await getCountryProviders(country);
  return providers.some((provider) => provider.id === providerId);
}
