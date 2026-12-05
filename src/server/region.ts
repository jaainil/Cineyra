import { DEFAULT_COUNTRY_CODE, normalizeCountryCode } from '@/constants/countries';
import { getUserId } from '@/server/auth';
import { getPreferences } from '@/server/preferences';

const TTL = 60_000;
const cache = new Map<string, { at: number; country: string }>();

/**
 * Resolves regional TMDB data for the requested country, then the saved country,
 * then the India default.
 */
export async function getRequestCountry(request: Request): Promise<string> {
  const selected = normalizeCountryCode(new URL(request.url).searchParams.get('country'));
  if (selected) return selected;
  if (!request.headers.get('authorization')) return DEFAULT_COUNTRY_CODE;
  const userId = await getUserId(request).catch(() => null);
  if (!userId) return DEFAULT_COUNTRY_CODE;
  return getUserCountry(userId);
}

export async function getUserCountry(userId: string): Promise<string> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < TTL) return hit.country;

  let country = DEFAULT_COUNTRY_CODE;
  let loaded = false;
  try {
    const preferences = await getPreferences(userId);
    country = normalizeCountryCode(preferences?.country) ?? DEFAULT_COUNTRY_CODE;
    loaded = true;
  } catch {
    // A missing database or migration should not break public catalogue reads,
    // but don't cache the fallback as if it were the user's real country.
  }
  if (loaded) cache.set(userId, { at: Date.now(), country });
  if (cache.size > 5000) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  return country;
}

export function invalidateUserCountry(userId: string) {
  cache.delete(userId);
}
