import { getCompany } from '@/server/tmdb';
import { enforceRateLimit } from '@/server/rate-limit';
import { apiError } from '@/server/log';

export async function GET(request: Request, { id }: Record<string, string>) {
  const limited = await enforceRateLimit(request, {
    name: 'company-detail',
    limit: 60,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const companyId = Number(id);
  if (!Number.isSafeInteger(companyId) || companyId < 1 || companyId > 2147483647) {
    return Response.json({ error: 'Invalid company id' }, { status: 400 });
  }

  try {
    const company = await getCompany(companyId);
    if (!company) {
      return Response.json({ error: 'Company not found' }, { status: 404 });
    }

    return Response.json(company, {
      headers: {
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    });
  } catch (error) {
    return apiError(request, 'companies.detail', error);
  }
}
