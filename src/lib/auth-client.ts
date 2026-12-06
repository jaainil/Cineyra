import '@/lib/web-crypto';

import { createAuthClient } from '@neon/auth';
import { BetterAuthReactAdapter } from '@neon/auth/react/adapters';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Neon Auth (Managed Better Auth) client.
 *
 * Neon's SDK is browser-first, so on native we also persist the session token
 * ourselves: the sign-up/sign-in payload returns a raw session token which we
 * turn back into the Better Auth session cookie on subsequent requests.
 */

export const AUTH_ORIGIN = process.env.EXPO_PUBLIC_APP_ORIGIN ?? 'http://localhost:8081';
if (!process.env.EXPO_PUBLIC_APP_ORIGIN && !__DEV__ && Platform.OS !== 'web') {
  console.warn(
    '[auth] EXPO_PUBLIC_APP_ORIGIN is missing. Native auth will send a localhost origin and may be rejected.'
  );
}
const AUTH_URL = process.env.EXPO_PUBLIC_NEON_AUTH_URL;

if (!AUTH_URL) {
  // Fail loudly in development; without it no auth call can work.
  console.warn(
    '[auth] EXPO_PUBLIC_NEON_AUTH_URL is missing. Run `neon deploy` and restart Expo.'
  );
}

const isWeb = Platform.OS === 'web';
const SESSION_KEY = 'neon.session.token';
const JWT_KEY = 'neon.session.jwt';
const JWT_AT_KEY = 'neon.session.jwt.at';
const JWT_TTL = 14 * 60 * 1000;

let sessionToken: string | null = null;
let authJwt: string | null = null;
let authJwtAt = 0;
let hydrated: Promise<void> | null = null;
let sessionLookup: Promise<string | null> | null = null;
/** Bumped on sign-out so late-resolving hydration can't resurrect tokens. */
let storageGeneration = 0;

// Web tokens live in memory only: the browser owns the httpOnly session
// cookie (credentials:'include'), and getSession() re-mints the JWT after a
// reload. Persisting them in localStorage would turn any XSS into full
// session theft (readable token + refreshable JWT).
const webTokenMemory = new Map<string, string>();

function readValue(key: string) {
  if (isWeb) return webTokenMemory.get(key) ?? null;
  return SecureStore.getItemAsync(key);
}

/**
 * iOS keychain items must stay on this device: with the default
 * WHEN_UNLOCKED accessibility a backup/restore to another device can migrate
 * the session token. THIS_DEVICE_ONLY prevents that migration (existing
 * entries are tightened the next time they are rewritten). The option is
 * iOS-only; Android ignores it.
 */
const SECURE_STORE_OPTIONS = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

function writeValue(key: string, value: string | null) {
  if (isWeb) {
    if (value === null) webTokenMemory.delete(key);
    else webTokenMemory.set(key, value);
    return;
  }
  if (value === null) return SecureStore.deleteItemAsync(key, SECURE_STORE_OPTIONS);
  return SecureStore.setItemAsync(key, value, SECURE_STORE_OPTIONS);
}

export function hydrateAuthStorage() {
  if (!hydrated) {
    const generation = storageGeneration;
    hydrated = Promise.all([
      readValue(SESSION_KEY),
      readValue(JWT_KEY),
      readValue(JWT_AT_KEY),
    ]).then(([token, jwt, at]) => {
      if (generation !== storageGeneration) return;
      sessionToken = token;
      authJwt = jwt;
      authJwtAt = Number(at ?? 0) || 0;
    });
  }
  return hydrated;
}

async function setSessionToken(token: string | null) {
  if (token !== sessionToken) sessionLookup = null;
  sessionToken = token;
  await writeValue(SESSION_KEY, token);
}

async function setAuthJwt(token: string | null) {
  authJwt = token;
  authJwtAt = token ? Date.now() : 0;
  sessionLookup = null;
  await Promise.all([
    writeValue(JWT_KEY, token),
    writeValue(JWT_AT_KEY, token ? String(authJwtAt) : null),
  ]);
}

function lookupSessionToken() {
  if (!sessionLookup) {
    sessionLookup = authClient
      .getSession()
      .then(async ({ data }) => {
        const token = (data?.session as { token?: string } | undefined)?.token ?? null;
        if (token) await setAuthJwt(token);
        return token;
      })
      .catch(() => null)
      .then((token) => {
        // A transient failure must not poison every later token request.
        if (!token) sessionLookup = null;
        return token;
      });
  }
  return sessionLookup;
}

/** The session cookie Better Auth would set. Only sent on native. */
function cookieHeader() {
  return sessionToken ? `__Secure-neon-auth.session_token=${sessionToken}` : '';
}

/**
 * Static headers for every auth request. The native session cookie is added in
 * `onRequest` below so it always reflects the latest stored token.
 */
const requestHeaders: Record<string, string> = {
  origin: AUTH_ORIGIN,
};

export const authClient = createAuthClient(AUTH_URL ?? 'http://localhost:8081', {
  adapter: BetterAuthReactAdapter({
    fetchOptions: {
      headers: requestHeaders,
      // On web the browser owns the session cookie. On native we persist the
      // token ourselves and attach it in `onRequest`; disabling the native
      // cookie jar prevents iOS/Android from also replaying a stale cookie.
      credentials: isWeb ? 'include' : 'omit',
      onRequest: (context) => {
        // Headers are normalised once when the client is created, so a getter
        // on `requestHeaders` would capture the empty token forever. Set the
        // session cookie per request instead.
        if (!isWeb && sessionToken) {
          context.headers.set('cookie', cookieHeader());
        }
      },
      onSuccess: async (ctx) => {
        const response = ctx.response;
        const setCookies = response.headers.getSetCookie?.() ?? [];
        const rawCookie = setCookies[0] ?? response.headers.get('set-cookie') ?? '';
        const match = rawCookie.match(/session_token=([^;]+)/);
        if (match?.[1]) {
          await setSessionToken(match[1]);
        }

        const jwt = response.headers.get('set-auth-jwt');
        if (jwt) {
          await setAuthJwt(jwt);
        }

        // Better Auth also returns a raw token in the payload. The Set-Cookie
        // value is the signed session token, so only use the payload as a
        // fallback when the header is unavailable (some native runtimes).
        const data = ctx.data as
          | { token?: string; session?: { token?: string | null } }
          | null
          | undefined;
        if (!match?.[1] && typeof data?.token === 'string' && data.token.length > 0) {
          await setSessionToken(data.token);
        }
        if (typeof data?.session?.token === 'string' && data.session.token.length > 0) {
          await setAuthJwt(data.session.token);
        }
      },
    },
  }),
});

/** JWT for authenticating calls to our own API routes. */
export async function getAuthToken() {
  await hydrateAuthStorage();

  // Neon Auth JWTs live for 15 minutes. Refresh before they expire, and fall
  // back to the previous token if the refresh request itself fails.
  const stillFresh = authJwt && Date.now() - authJwtAt < JWT_TTL;
  if (stillFresh) return authJwt;

  const refreshed = await lookupSessionToken();
  return refreshed ?? authJwt;
}

/** Forces one session lookup, used after a 401 from our own API. */
export async function refreshAuthToken() {
  await hydrateAuthStorage();
  // Swap JWTs atomically: only a successful lookup replaces the stored JWT.
  // Clearing first left the client tokenless for the whole session when the
  // lookup failed, despite a still-valid server session.
  sessionLookup = null;
  return lookupSessionToken();
}

export async function clearAuthSession() {
  storageGeneration += 1;
  hydrated = null;
  sessionLookup = null;
  await setSessionToken(null);
  await setAuthJwt(null);
}

/**
 * Adopt a session started outside this client (for example the username
 * sign-in route). The token must be the signed `Set-Cookie` value.
 */
export async function adoptAuthSession(token: string, jwt?: string | null) {
  await hydrateAuthStorage();
  await setSessionToken(token);
  if (jwt) await setAuthJwt(jwt);
}

function sessionCookieValue(headers: Headers) {
  const entries = headers.getSetCookie?.() ?? [headers.get('set-cookie') ?? ''];
  return entries.join(', ').match(/session_token=([^;,\s]+)/)?.[1] ?? '';
}

type OtpResult = {
  ok: boolean;
  error?: string;
  disabled?: boolean;
  user?: AuthUser | null;
  signedIn?: boolean;
};

async function postAuth(path: string, body: unknown) {
  if (!AUTH_URL) throw new Error('EXPO_PUBLIC_NEON_AUTH_URL is not configured');
  return fetch(`${AUTH_URL}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: AUTH_ORIGIN },
    // On web the browser owns the session cookie; native persists the token
    // itself, so a cookie jar must not replay a stale one.
    credentials: isWeb ? 'include' : 'omit',
    body: JSON.stringify(body),
  });
}

/** Request a fresh email verification code (OTP-mode branches). */
export async function sendEmailVerificationCode(email: string): Promise<OtpResult> {
  try {
    const response = await postAuth('/email-otp/send-verification-otp', {
      email,
      type: 'email-verification',
    });
    if (response.ok) return { ok: true };
    const data = (await response.json().catch(() => null)) as
      | { message?: string; code?: string }
      | null;
    return {
      ok: false,
      // A missing/disabled OTP plugin answers 400/404; other statuses are real
      // failures and should not silently fall back to a link.
      disabled: response.status === 400 || response.status === 404,
      error: friendlyAuthError(data),
    };
  } catch {
    return { ok: false, error: 'Could not send a verification code right now.' };
  }
}

/** Send a 6-digit password-reset code to an account email. */
export async function requestPasswordResetCode(email: string): Promise<OtpResult> {
  try {
    const response = await postAuth('/email-otp/request-password-reset', { email });
    if (response.ok) return { ok: true };
    const data = (await response.json().catch(() => null)) as
      | { message?: string; code?: string }
      | null;
    // Anti-enumeration: if the upstream distinguishes "no such account", the
    // answer must be indistinguishable from a dispatched code — otherwise
    // this endpoint becomes an account-existence oracle.
    const code = (data?.code ?? '').toUpperCase();
    const message = data?.message ?? '';
    if (
      code.includes('USER_NOT_FOUND') ||
      /user not found|no such user|account (does not|doesn't) exist/i.test(message)
    ) {
      return { ok: true };
    }
    return { ok: false, error: friendlyAuthError(data) };
  } catch {
    return { ok: false, error: 'Could not send a reset code right now.' };
  }
}

/** Set a new password using the code emailed by the reset request. */
export async function resetPasswordWithEmailCode(input: {
  email: string;
  code: string;
  password: string;
}): Promise<OtpResult> {
  try {
    const response = await postAuth('/email-otp/reset-password', {
      email: input.email,
      otp: input.code,
      password: input.password,
    });
    if (response.ok) return { ok: true };
    const data = (await response.json().catch(() => null)) as
      | { message?: string; code?: string }
      | null;
    return { ok: false, error: friendlyAuthError(data) };
  } catch {
    return { ok: false, error: 'Could not reset the password right now.' };
  }
}

/** Verify an email with a code and adopt the session when one is issued. */
export async function verifyEmailVerificationCode(
  email: string,
  otp: string
): Promise<OtpResult> {
  try {
    const response = await postAuth('/email-otp/verify-email', { email, otp });
    const data = (await response.json().catch(() => null)) as
      | { user?: AuthUser; token?: string | null; message?: string; code?: string }
      | null;
    if (!response.ok) {
      return { ok: false, error: friendlyAuthError(data) };
    }

    const token = sessionCookieValue(response.headers) || data?.token || '';
    if (token) {
      await adoptAuthSession(token, response.headers.get('set-auth-jwt'));
    }
    return { ok: true, user: data?.user ?? null, signedIn: !!token };
  } catch {
    return { ok: false, error: 'Could not verify that code. Try again in a moment.' };
  }
}

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  image?: string | null;
  emailVerified?: boolean;
};

export function friendlyAuthError(error: { message?: string; code?: string } | null) {
  if (!error) return 'Something went wrong. Please try again.';
  const code = (error.code ?? '').toUpperCase();
  const message = error.message ?? '';
  if (code.includes('USER_ALREADY_EXISTS') || /already exists/i.test(message)) {
    return 'An account with this email already exists. Try signing in.';
  }
  if (code.includes('INVALID_EMAIL_OR_PASSWORD') || /invalid.*(credentials|password)/i.test(message)) {
    return 'That email or username and password don’t match.';
  }
  if (code.includes('EMAIL_NOT_VERIFIED') || /not verified/i.test(message)) {
    return 'Verify your email before signing in.';
  }
  if (code.includes('OTP') || /invalid.*(otp|code)|code.*(expired|invalid)/i.test(message)) {
    return 'That code is invalid or has expired. Request a new one.';
  }
  if (code.includes('PASSWORD_TOO_SHORT') || /password.*(short|8)/i.test(message)) {
    return 'Use at least 8 characters for your password.';
  }
  if (code.includes('INVALID_EMAIL') || /invalid email/i.test(message)) {
    return 'Enter a valid email address.';
  }
  if (/rate limit/i.test(message)) {
    return 'Too many attempts. Wait a moment and try again.';
  }
  return message || 'Something went wrong. Please try again.';
}
