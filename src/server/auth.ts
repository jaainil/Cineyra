import { createRemoteJWKSet, jwtVerify } from 'jose';

import { getSql } from '@/server/db';

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

/**
 * Deleted-account tombstones (public.account_deletions), previously written
 * but never read: a still-valid JWT (15 min) kept working after deletion,
 * producing empty 200s on reads and FK 500s on writes. Confirmed deletions
 * are cached permanently (deletion is irreversible); live users are only
 * re-checked every 30s to bound the extra query cost.
 */
const confirmedDeleted = new Set<string>();
const lastCheckedLive = new Map<string, number>();
const LIVE_RECHECK_MS = 30_000;

async function isDeletedAccount(userId: string): Promise<boolean> {
  if (confirmedDeleted.has(userId)) return true;
  const checkedAt = lastCheckedLive.get(userId);
  if (checkedAt && Date.now() - checkedAt < LIVE_RECHECK_MS) return false;
  try {
    const rows = await getSql()`
      select 1 from public.account_deletions where user_id = ${userId}::uuid limit 1
    `;
    if (rows.length) {
      confirmedDeleted.add(userId);
      lastCheckedLive.delete(userId);
      // Bound the process-lifetime caches so a long-lived instance cannot
      // grow them without limit as distinct accounts authenticate.
      if (confirmedDeleted.size > 5000) {
        const oldest = confirmedDeleted.values().next().value;
        if (oldest) confirmedDeleted.delete(oldest);
      }
      return true;
    }
    lastCheckedLive.set(userId, Date.now());
    if (lastCheckedLive.size > 5000) {
      const oldest = lastCheckedLive.keys().next().value;
      if (oldest) lastCheckedLive.delete(oldest);
    }
  } catch {
    // If the DB is unreachable the route handler will fail anyway; don't
    // turn a transient outage into a forced sign-out for everyone.
  }
  return false;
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

/**
 * Returns the Neon Auth user id when the request carries a valid JWT.
 * The app uses short-lived (15 min) tokens minted by Managed Better Auth.
 */
export async function getUserId(request: Request): Promise<string | null> {
  const header = request.headers.get('authorization');
  if (!header?.startsWith('Bearer ')) return null;

  try {
    const token = header.slice('Bearer '.length);
    const issuer = getIssuer();
    const { payload } = await jwtVerify(token, getJwks(), {
      issuer,
      audience: issuer,
      // Neon Auth (Managed Better Auth) signs with asymmetric keys only
      // (EdDSA on current branches). Pinning the accepted algorithms stops
      // algorithm-confusion tokens (e.g. alg=none or an HMAC reusing the
      // public key bytes) from ever reaching key selection.
      algorithms: ['EdDSA', 'RS256', 'PS256', 'ES256', 'ES384', 'ES512'],
    });
    if (typeof payload.sub !== 'string') return null;
    if (await isDeletedAccount(payload.sub)) return null;
    return payload.sub;
  } catch {
    return null;
  }
}

export function unauthorized() {
  return Response.json(
    { error: 'Sign in to continue' },
    { status: 401, headers: { 'Cache-Control': 'no-store' } }
  );
}
