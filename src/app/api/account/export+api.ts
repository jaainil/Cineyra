import { exportAccount } from '@/server/account';
import { requireRecentAuth } from '@/server/auth';
import { parseJsonBody } from '@/server/body';
import { enforceRateLimit } from '@/server/rate-limit';
import { confirmPassword, passwordRequired } from '@/server/reauth';
import { apiError } from '@/server/log';

/** Export moved to POST so the password travels in the body, never the URL. */
export function GET() {
  return passwordRequired();
}

export async function POST(request: Request) {
  const auth = await requireRecentAuth(request);
  if ('response' in auth) return auth.response;
  const { userId } = auth;

  const parsedBody = await parseJsonBody<{ password?: unknown }>(request, 8 * 1024);
  if (!parsedBody.ok) return parsedBody.response;
  const refused = await confirmPassword(request, userId, parsedBody.body?.password);
  if (refused) return refused;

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
