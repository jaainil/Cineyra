import { deleteAccount } from '@/server/account';
import { requireRecentAuth } from '@/server/auth';
import { parseJsonBody } from '@/server/body';
import { enforceRateLimit } from '@/server/rate-limit';
import { confirmPassword } from '@/server/reauth';
import { apiError } from '@/server/log';

export async function DELETE(request: Request) {
  const auth = await requireRecentAuth(request);
  if ('response' in auth) return auth.response;
  const { userId } = auth;

  const parsedBody = await parseJsonBody<{ password?: unknown }>(request, 8 * 1024);
  if (!parsedBody.ok) return parsedBody.response;
  const refused = await confirmPassword(request, userId, parsedBody.body?.password);
  if (refused) return refused;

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
