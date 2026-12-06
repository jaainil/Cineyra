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
