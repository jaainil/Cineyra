import { createRemoteJWKSet, jwtVerify } from 'jose';

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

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
    });
    return typeof payload.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
}

export function unauthorized() {
  return Response.json({ error: 'Sign in to continue' }, { status: 401 });
}
