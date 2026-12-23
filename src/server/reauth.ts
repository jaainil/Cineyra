import { getSql } from '@/server/db';
import { logError, logWarn } from '@/server/log';
import { enforceRateLimit } from '@/server/rate-limit';

const UPSTREAM_TIMEOUT_MS = 8_000;

export function authOrigin(request: Request) {
  const configured = process.env.EXPO_PUBLIC_APP_ORIGIN;
  if (configured) return configured;
  try {
    return new URL(request.url).origin;
  } catch {
    return 'http://localhost:8081';
  }
}

function refuse(error: string, code: string, status = 403) {
  return Response.json({ error, code }, { status, headers: { 'Cache-Control': 'no-store' } });
}

/** Older app versions call the account routes without a password. */
export function passwordRequired() {
  return refuse(
    'Enter your password to continue. If you don’t see a password field, update the app.',
    'reauth_required'
  );
}

/** The password check opens a session upstream; close it so none is left behind. */
async function endTemporarySession(baseUrl: string, origin: string, response: Response) {
  const cookies = response.headers.getSetCookie?.() ?? [];
  const cookie = cookies
    .map((value) => value.split(';')[0])
    .filter((value) => value.includes('session_token='))
    .join('; ');
  if (!cookie) return;
  try {
    const result = await fetch(`${baseUrl}/sign-out`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin, cookie },
      body: '{}',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!result.ok) logWarn('reauth.session_cleanup', { status: result.status });
  } catch (error) {
    logWarn('reauth.session_cleanup', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Re-checks the account password before export or deletion. A session alone
 * can always mint a fresh JWT, so token age cannot prove the owner is present.
 * Returns null when the password is right, otherwise the response to send.
 */
export async function confirmPassword(
  request: Request,
  userId: string,
  password: unknown
): Promise<Response | null> {
  if (typeof password !== 'string' || !password || password.length > 256) return passwordRequired();

  const limited = await enforceRateLimit(request, {
    name: 'account-reauth',
    limit: 5,
    windowSeconds: 15 * 60,
    userId,
    failClosed: true,
  });
  if (limited) return limited;

  const unavailable = () =>
    refuse('Could not check your password right now. Try again in a moment.', 'reauth_unavailable', 503);
  const baseUrl = process.env.NEON_AUTH_BASE_URL;
  if (!baseUrl) return unavailable();

  try {
    const rows = await getSql()`
      select email from neon_auth."user" where id = ${userId}::uuid
    `;
    const email = (rows[0] as { email?: string } | undefined)?.email;
    if (!email) return unavailable();

    const origin = authOrigin(request);
    const response = await fetch(`${baseUrl}/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (response.status === 429) {
      return refuse('Too many attempts. Wait a moment and try again.', 'rate_limited', 429);
    }
    if (response.status === 400 || response.status === 401) {
      return refuse('That password is incorrect.', 'password_incorrect');
    }
    if (!response.ok) return unavailable();

    const data = (await response.json().catch(() => null)) as { user?: { id?: string } } | null;
    await endTemporarySession(baseUrl, origin, response);
    return data?.user?.id === userId ? null : refuse('That password is incorrect.', 'password_incorrect');
  } catch (error) {
    logError('reauth.password', error);
    return unavailable();
  }
}
