import { getPerson } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request, { id }: Record<string, string>) {
  const limited = await enforceRateLimit(request, {
    name: 'person-detail',
    limit: 60,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const personId = Number(id);
  if (!Number.isSafeInteger(personId) || personId < 1 || personId > 2147483647) {
    return Response.json({ error: 'Invalid person id' }, { status: 400 });
  }

  const person = await getPerson(personId);
  if (!person) {
    return Response.json({ error: 'Person not found' }, { status: 404 });
  }

  return Response.json(person, {
    headers: {
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}
