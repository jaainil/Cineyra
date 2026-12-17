import { createRemoteJWKSet, jwtVerify } from 'jose';

import { getSql } from '@/server/db';

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

/**
 * Deleted-account tombstones (public.account_deletions), previously written
 * but never read: a still-valid JWT (15 min) kept working after deletion,
 * producing empty 200s on reads and FK 500s on writes. Confirmed deletions
 * are cached; live users are checked on every authenticated request so a
 * different server instance cannot accept a deleted account's JWT.
 */
const confirmedDeleted = new Set<string>();

async function isDeletedAccount(userId: string): Promise<boolean> {
  if (confirmedDeleted.has(userId)) return true;
  const rows = await getSql()`
    select 1 from public.account_deletions where user_id = ${userId}::uuid
  `;
  if (!rows.length) return false;
  confirmedDeleted.add(userId);
  if (confirmedDeleted.size > 5000) {
    const oldest = confirmedDeleted.values().next().value;
    if (oldest) confirmedDeleted.delete(oldest);
  }
  return true;
}

function getIssuer() {
  const base = process.env.NEON_AUTH_BASE_URL;
  if (!base) throw new Error('NEON_AUTH_BASE_URL is not configured');
  return new URL(base).origin;
}

function getJwks() {
  if (!jwks) {
    const url = process.env.NEON_AUTH_JWKS_URL;
    if (!url) throw new Error('NEON_AUTH_JWKS_URL is not configured');
    jwks = createRemoteJWKSet(new URL(url));
  }
  return jwks;
}

export type AuthContext = {
  userId: string;
  /** Epoch ms of the authentication event (auth_time, falling back to iat). */
  authenticatedAt: number;
};

export const STEP_UP_MAX_AGE_MS = 5 * 60 * 1000;

function authenticatedAtFromPayload(payload: Record<string, unknown>) {
  const claim = typeof payload.auth_time === 'number' ? payload.auth_time : payload.iat;
  return typeof claim === 'number' && Number.isFinite(claim) ? claim * 1000 : 0;
}

/**
 * Verifies the Bearer token and returns the user id plus token freshness.
 * The app uses short-lived (15 min) tokens minted by Managed Better Auth.
 */
export async function getAuthContext(request: Request): Promise<AuthContext | null> {
  const header = request.headers.get('authorization');
  if (!header?.startsWith('Bearer ')) return null;

  try {
    const token = header.slice('Bearer '.length);
    const issuer = getIssuer();
    const { payload } = await jwtVerify(token, getJwks(), {
      issuer,
      audience: issuer,
      requiredClaims: ['sub', 'exp'],
      // Neon Auth (Managed Better Auth) signs with asymmetric keys only
      // (EdDSA on current branches). Pinning the accepted algorithms stops
      // algorithm-confusion tokens (e.g. alg=none or an HMAC reusing the
      // public key bytes) from ever reaching key selection.
      algorithms: ['EdDSA', 'RS256', 'PS256', 'ES256', 'ES384', 'ES512'],
    });
    if (typeof payload.sub !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(payload.sub)) {
      return null;
    }
    if (await isDeletedAccount(payload.sub)) return null;
    return {
      userId: payload.sub,
      authenticatedAt: authenticatedAtFromPayload(payload as Record<string, unknown>),
    };
  } catch {
    return null;
  }
}

export async function getUserId(request: Request): Promise<string | null> {
  return (await getAuthContext(request))?.userId ?? null;
}

/**
 * Sensitive account actions (export, deletion) require a recently issued
 * token. The client forces a fresh session token before calling them, so a
 * long-lived stolen/old bearer token cannot delete or exfiltrate an account.
 */
export async function requireRecentAuth(
  request: Request,
  maxAgeMs = STEP_UP_MAX_AGE_MS
): Promise<{ userId: string } | { response: Response }> {
  const auth = await getAuthContext(request);
  if (!auth) return { response: unauthorized() };
  const now = Date.now();
  if (!auth.authenticatedAt || now - auth.authenticatedAt > maxAgeMs || auth.authenticatedAt > now + 60_000) {
    return {
      response: Response.json(
        {
          error: 'Confirm your identity to continue. Sign out and sign in again.',
          code: 'reauth_required',
        },
        { status: 403, headers: { 'Cache-Control': 'no-store' } }
      ),
    };
  }
  return { userId: auth.userId };
}

export function unauthorized() {
  return Response.json(
    { error: 'Sign in to continue' },
    { status: 401, headers: { 'Cache-Control': 'no-store' } }
  );
}
