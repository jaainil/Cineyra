import { getCollections } from '@/server/collections';
import { getRequestCountry } from '@/server/region';
import { enforceRateLimit } from '@/server/rate-limit';
import { apiError } from '@/server/log';

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'collections',
    limit: 60,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const country = await getRequestCountry(request);
  try {
    const collections = await getCollections(country);
    return Response.json(
      { collections },
      {
        headers: {
          'Cache-Control': 'private, no-store',
          Vary: 'Authorization',
          'X-Country': country,
        },
      }
    );
  } catch (error) {
    return apiError(request, 'collections.list', error);
  }
}
