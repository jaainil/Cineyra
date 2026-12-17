import { deleteAccount } from '@/server/account';
import { requireRecentAuth } from '@/server/auth';
import { enforceRateLimit } from '@/server/rate-limit';
import { apiError } from '@/server/log';

export async function DELETE(request: Request) {
  const auth = await requireRecentAuth(request);
  if ('response' in auth) return auth.response;
  const { userId } = auth;

  const limited = await enforceRateLimit(request, {
    name: 'account-delete',
    limit: 3,
    windowSeconds: 60 * 60,
    userId,
  });
  if (limited) return limited;

  try {
    const result = await deleteAccount(userId);
    return Response.json(
      { ok: true, authDeleted: result.authDeleted },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    return apiError(request, 'account.delete', error);
  }
}
