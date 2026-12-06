import { parseJsonBody } from '@/server/body';
import { getSql } from '@/server/db';
import { enforceRateLimit } from '@/server/rate-limit';

/**
 * Sign in with an email address or a profile username.
 *
 * Better Auth only knows about emails, so a username is resolved to its
 * account server-side and the sign-in is proxied. The email never reaches the
 * client, and a wrong username and a wrong password answer identically.
 */

type SignInPayload = {
  token?: string;
  user?: {
    id: string;
    email: string;
    name: string;
    image?: string | null;
    emailVerified?: boolean;
  } | null;
  code?: string;
  message?: string;
};

const GENERIC_ERROR = 'That email or username and password don’t match.';
const UPSTREAM_TIMEOUT_MS = 8_000;

function authOrigin(request: Request) {
  const configured = process.env.EXPO_PUBLIC_APP_ORIGIN;
  if (configured) return configured;
  try {
    return new URL(request.url).origin;
  } catch {
    return 'http://localhost:8081';
  }
}

/**
 * Burn one upstream sign-in attempt so the "username not found" path takes
 * about as long as the "found, wrong password" path. Without this the two
 * differ by a full network round-trip and registered usernames can be
 * enumerated by timing, despite identical response bodies.
 */
async function burnDummySignIn(request: Request) {
  const baseUrl = process.env.NEON_AUTH_BASE_URL;
  if (!baseUrl) return;
  try {
    await fetch(`${baseUrl}/sign-in/email`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: authOrigin(request),
      },
      body: JSON.stringify({
        email: `nonexistent-${crypto.randomUUID()}@example.invalid`,
        password: `Dummy-${crypto.randomUUID()}-Aa1!`,
      }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    // Timing equalization is best-effort.
  }
}

export async function POST(request: Request) {
  const limited = await enforceRateLimit(request, {
    name: 'auth-signin',
    limit: 20,
    windowSeconds: 60,
    failClosed: true,
  });
  if (limited) return limited;

  const parsedBody = await parseJsonBody<{ identifier?: unknown; password?: unknown }>(request, 8 * 1024);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  const identifier = typeof body?.identifier === 'string' ? body.identifier.trim().replace(/^@/, '') : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!identifier || identifier.length > 254 || !password || password.length > 256) {
    return Response.json({ error: 'Enter your email or username and password.' }, { status: 400 });
  }

  const perIdentifier = await enforceRateLimit(request, {
    name: 'auth-signin-id',
    limit: 10,
    windowSeconds: 60,
    userId: `identifier:${identifier.toLowerCase()}`.slice(0, 120),
    failClosed: true,
  });
  if (perIdentifier) return perIdentifier;

  const isEmail = identifier.includes('@');
  let email = identifier.toLowerCase();

  if (!isEmail) {
    if (!/^[a-z0-9_]{3,24}$/i.test(identifier)) {
      await burnDummySignIn(request);
      return Response.json({ error: GENERIC_ERROR }, { status: 401 });
    }
    try {
      const rows = await getSql()`
        select u.email
        from public.profiles p
        join neon_auth."user" u on u.id = p.id
        where lower(p.username) = lower(${identifier})
        limit 1
      `;
      const found = rows[0] as { email?: string } | undefined;
      if (!found?.email) {
        await burnDummySignIn(request);
        return Response.json({ error: GENERIC_ERROR }, { status: 401 });
      }
      email = found.email;
    } catch (error) {
      console.error('[auth-signin] username lookup', error);
      return Response.json({ error: 'Could not sign in right now. Try again in a moment.' }, { status: 503 });
    }
  }

  const baseUrl = process.env.NEON_AUTH_BASE_URL;
  if (!baseUrl) {
    console.error('[auth-signin] NEON_AUTH_BASE_URL is not configured');
    return Response.json({ error: 'Sign-in is not configured.' }, { status: 500 });
  }

  let response: Response;
  let data: SignInPayload | null;
  try {
    response = await fetch(`${baseUrl}/sign-in/email`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: authOrigin(request),
      },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    data = await response.json() as SignInPayload | null;
  } catch (error) {
    console.error('[auth-signin] upstream request', error);
    return Response.json({ error: 'Could not reach the sign-in service.' }, { status: 503 });
  }

  if (!response.ok) {
    const code = (data?.code ?? '').toUpperCase();
    if (code === 'EMAIL_NOT_VERIFIED' || /not verified/i.test(data?.message ?? '')) {
      return Response.json(
        {
          error: 'Verify your email before signing in.',
          needsVerification: true,
          email,
        },
        { status: 403, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    if (response.status === 429) {
      return Response.json(
        { error: 'Too many attempts. Wait a moment and try again.' },
        { status: 429 }
      );
    }
    return Response.json({ error: GENERIC_ERROR }, { status: 401 });
  }

  // Better Auth signs the session cookie; the raw `data.token` is not accepted
  // as a cookie on later requests. Keep the signed Set-Cookie value.
  const setCookies = response.headers.getSetCookie?.();
  const rawCookie = setCookies?.length ? setCookies.join(', ') : response.headers.get('set-cookie') ?? '';
  const signedToken = rawCookie.match(/session_token=([^;,\s]+)/)?.[1] ?? '';
  const token = signedToken || data?.token || '';

  if (!token) {
    console.error('[auth-signin] upstream returned no session token');
    return Response.json({ error: 'Could not start a session. Try again.' }, { status: 502 });
  }

  const user = data?.user
    ? {
        id: data.user.id,
        email: data.user.email,
        name: data.user.name,
        image: data.user.image ?? null,
        emailVerified: data.user.emailVerified,
      }
    : null;

  return Response.json(
    {
      token,
      jwt: response.headers.get('set-auth-jwt'),
      user,
      // Returned only after the password checked out. Web uses it to sign in
      // through the auth client so the browser receives the session cookie.
      email,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
