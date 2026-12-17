import { normalizeCountryCode } from '@/constants/countries';
import { GENRE_BY_ID } from '@/constants/genres';
import { INDUSTRY_BY_KEY } from '@/constants/industries';
import { VIBES } from '@/lib/vibes';
import { getUserId, unauthorized } from '@/server/auth';
import { parseJsonBody } from '@/server/body';
import { apiError } from '@/server/log';
import { getPreferences, savePreferences, type SavePreferencesInput } from '@/server/preferences';
import { invalidateRecommendations } from '@/server/recommendations';
import { invalidateUserCountry } from '@/server/region';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();
  const limited = await enforceRateLimit(request, {
    name: 'preferences-read',
    limit: 60,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;
  try {
    const preferences = await getPreferences(userId);
    return Response.json({ preferences }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(request, 'preferences.read', error);
  }
}

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'preferences-write',
    limit: 30,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  if (!body || typeof body !== 'object') {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const raw = body as Record<string, unknown>;
  const starterMovieIds = Array.isArray(raw.starterMovieIds)
    ? [...new Set(raw.starterMovieIds.filter((id): id is number =>
        typeof id === 'number' && Number.isInteger(id) && id > 0 && id <= 2147483647
      ))].slice(0, 50).sort((a, b) => a - b)
    : undefined;
  const industries = Array.isArray(raw.industries)
    ? [...new Set(raw.industries.filter((key): key is string =>
        typeof key === 'string' && INDUSTRY_BY_KEY.has(key)
      ))].slice(0, 20)
    : undefined;
  const languages = Array.isArray(raw.languages)
    ? [...new Set(raw.languages.filter((code): code is string =>
        typeof code === 'string' && /^[a-z]{2}$/.test(code)
      ))].slice(0, 20)
    : undefined;
  const rawMoods = Array.isArray(raw.moods) ? raw.moods : null;
  const moods = rawMoods
    ? VIBES.filter((vibe) => rawMoods.includes(vibe)).slice(0, 6)
    : undefined;
  const discoveryLevel = typeof raw.discoveryLevel === 'number' && Number.isFinite(raw.discoveryLevel)
    ? Math.max(0, Math.min(100, Math.round(raw.discoveryLevel)))
    : undefined;
  const genres = Array.isArray(raw.genres)
    ? raw.genres.slice(0, 50).flatMap((genre) => {
        if (!genre || typeof genre !== 'object') return [];
        const id = Number((genre as Record<string, unknown>).id);
        const known = GENRE_BY_ID.get(id);
        return known ? [{ id: known.id, name: known.name }] : [];
      })
    : undefined;
  const directors = Array.isArray(raw.directors)
    ? raw.directors.slice(0, 50).flatMap((director) => {
        if (!director || typeof director !== 'object') return [];
        const value = director as Record<string, unknown>;
        const id = Number(value.id);
        if (!Number.isSafeInteger(id) || id < 1 || typeof value.name !== 'string') return [];
        return [
          {
            id,
            name: value.name.trim().slice(0, 120),
            profilePath:
              typeof value.profilePath === 'string' ? value.profilePath : null,
          },
        ];
      })
    : undefined;

  const country =
    raw.country === undefined ? undefined : normalizeCountryCode(raw.country) ?? null;
  if (raw.country !== undefined && !country) {
    return Response.json({ error: 'Choose a supported country' }, { status: 400 });
  }

  const input: SavePreferencesInput = {
    industries,
    languages,
    genres,
    directors,
    moods,
    country: country ?? undefined,
    onboardingCompleted:
      typeof raw.onboardingCompleted === 'boolean' ? raw.onboardingCompleted : undefined,
    discoveryLevel,
    starterMovieIds,
  };

  let saved: Awaited<ReturnType<typeof savePreferences>>;
  try {
    saved = await savePreferences(userId, input);
  } catch (error) {
    return apiError(request, 'preferences.write', error);
  }
  if (industries !== undefined || languages !== undefined || genres !== undefined ||
      directors !== undefined || moods !== undefined || discoveryLevel !== undefined ||
      country !== undefined || saved.starterFilmsSaved) {
    await invalidateRecommendations(userId);
  }
  if (country !== undefined) invalidateUserCountry(userId);
  return Response.json(saved, { headers: { 'Cache-Control': 'private, no-store' } });
}
