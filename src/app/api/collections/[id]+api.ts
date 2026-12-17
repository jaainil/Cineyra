import { getCollection } from '@/server/collections';
import { getRequestCountry } from '@/server/region';
import { enforceRateLimit } from '@/server/rate-limit';
import { apiError } from '@/server/log';

export async function GET(request: Request, { id }: Record<string, string>) {
  const limited = await enforceRateLimit(request, {
    name: 'collection-detail',
    limit: 60,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const country = await getRequestCountry(request);
  try {
    const collection = await getCollection(id, country);
    if (!collection) {
      return Response.json({ error: 'Collection not found' }, { status: 404 });
    }
    return Response.json(collection, {
      headers: {
        'Cache-Control': 'private, no-store',
        Vary: 'Authorization',
        'X-Country': country,
      },
    });
  } catch (error) {
    return apiError(request, 'collections.detail', error);
  }
}
