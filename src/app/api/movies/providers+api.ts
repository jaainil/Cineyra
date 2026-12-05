import { getCountryProviders } from '@/server/providers';
import { getRequestCountry } from '@/server/region';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'providers',
    limit: 60,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const country = await getRequestCountry(request);
  const payload = await getCountryProviders(country);
  return Response.json(payload, {
    headers: {
      'Cache-Control': 'private, no-store',
      Vary: 'Authorization',
      'X-Country': country,
    },
  });
}
