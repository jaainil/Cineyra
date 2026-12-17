import { getMostInterested } from '@/server/interest';
import { getRequestCountry } from '@/server/region';
import { enforceRateLimit } from '@/server/rate-limit';
import { apiError } from '@/server/log';
import type { InterestWindow } from '@/types/movie';

const WINDOWS: InterestWindow[] = ['week', 'month', 'quarter', 'year', 'all'];

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'movies-interest',
    limit: 60,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const url = new URL(request.url);
  const requested = url.searchParams.get('window') as InterestWindow | null;
  const window = requested && WINDOWS.includes(requested) ? requested : 'week';
  const country = await getRequestCountry(request);

  try {
    const feed = await getMostInterested(window, country);
    return Response.json(feed, {
      headers: {
        'Cache-Control': 'private, no-store',
        Vary: 'Authorization',
        'X-Country': country,
      },
    });
  } catch (error) {
    return apiError(request, 'movies.interest', error);
  }
}
