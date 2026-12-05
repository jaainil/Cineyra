import { deleteAccount } from '@/server/account';
import { getUserId, unauthorized } from '@/server/auth';
import { enforceRateLimit } from '@/server/rate-limit';

export async function DELETE(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'account-delete',
    limit: 3,
    windowSeconds: 60 * 60,
    userId,
  });
  if (limited) return limited;

  const result = await deleteAccount(userId);
  return Response.json(
    { ok: true, authDeleted: result.authDeleted },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
