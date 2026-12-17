import { searchPeople } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';
import { apiError } from '@/server/log';

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'people-search',
    limit: 60,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const url = new URL(request.url);
  const query = (url.searchParams.get('query') ?? '').trim().slice(0, 80);
  if (query.length < 2) {
    return Response.json({ people: [] }, { headers: { 'Cache-Control': 'no-store' } });
  }

  try {
    const people = await searchPeople(query);
    return Response.json(
      { people },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=3600',
        },
      }
    );
  } catch (error) {
    return apiError(request, 'people.search', error);
  }
}
