import { exportAccount } from '@/server/account';
import { requireRecentAuth } from '@/server/auth';
import { enforceRateLimit } from '@/server/rate-limit';
import { apiError } from '@/server/log';

export async function GET(request: Request) {
  const auth = await requireRecentAuth(request);
  if ('response' in auth) return auth.response;
  const { userId } = auth;

  const limited = await enforceRateLimit(request, {
    name: 'account-export',
    limit: 5,
    windowSeconds: 60 * 60,
    userId,
  });
  if (limited) return limited;

  let data: Awaited<ReturnType<typeof exportAccount>>;
  try {
    data = await exportAccount(userId);
  } catch (error) {
    return apiError(request, 'account.export', error);
  }
  return Response.json(data, {
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Disposition': 'attachment; filename="cineyra-export.json"',
    },
  });
}
