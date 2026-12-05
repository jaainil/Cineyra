import { getRequestCountry } from '@/server/region';
import { getHomeFeed } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'movies-home',
    limit: 120,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const country = await getRequestCountry(request);
  const feed = await getHomeFeed(country);
  return Response.json(feed, {
    headers: {
      'Cache-Control': 'private, no-store',
      Vary: 'Authorization',
      'X-Country': country,
    },
  });
}
