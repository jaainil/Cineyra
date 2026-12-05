import { exportAccount } from '@/server/account';
import { getUserId, unauthorized } from '@/server/auth';
import { enforceRateLimit } from '@/server/rate-limit';

export async function GET(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'account-export',
    limit: 5,
    windowSeconds: 60 * 60,
    userId,
  });
  if (limited) return limited;

  const data = await exportAccount(userId);
  return Response.json(data, {
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Disposition': 'attachment; filename="cineyra-export.json"',
    },
  });
}
