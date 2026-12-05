import { isCountryProvider } from '@/server/providers';
import { getRequestCountry } from '@/server/region';
import { getShows } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'tv-catalog',
    limit: 60,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const params = new URL(request.url).searchParams;
  const country = await getRequestCountry(request);
  const requestedProvider = Number(params.get('provider'));
  const provider =
    Number.isSafeInteger(requestedProvider) && requestedProvider > 0 &&
    (await isCountryProvider(requestedProvider, country).catch(() => false))
      ? requestedProvider
      : undefined;
  try {
    const shows = await getShows(
      (params.get('query') ?? '').trim().slice(0, 120),
      provider,
      country
    );
    return Response.json(
      { shows, source: 'tmdb' },
      { headers: { 'Cache-Control': 'private, no-store', Vary: 'Authorization', 'X-Country': country } }
    );
  } catch {
    return Response.json(
      { shows: [], source: 'offline' },
      {
        headers: {
          'Cache-Control': 'private, no-store',
          Vary: 'Authorization',
          'X-Country': country,
        },
      }
    );
  }
}
