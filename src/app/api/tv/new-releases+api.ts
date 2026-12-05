import { getRequestCountry } from '@/server/region';
import { getNewTvReleases } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';
import type { NewTvReleasesPayload } from '@/types/tv';

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'tv-new-releases',
    limit: 60,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const country = await getRequestCountry(request);
  try {
    const releases = await getNewTvReleases(country);
    const payload: NewTvReleasesPayload = {
      releases,
      country,
      source: releases.length ? 'tmdb' : 'offline',
    };
    return Response.json(payload, {
      headers: {
        'Cache-Control': 'private, no-store',
        Vary: 'Authorization',
        'X-Country': country,
      },
    });
  } catch {
    const payload: NewTvReleasesPayload = { releases: [], country, source: 'offline' };
    return Response.json(payload, {
      headers: {
        'Cache-Control': 'private, no-store',
        Vary: 'Authorization',
        'X-Country': country,
      },
    });
  }
}
