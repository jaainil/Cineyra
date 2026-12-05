#!/usr/bin/env node
/**
 * Neon Auth smoke test.
 *
 * Creates a real email/password account against the linked Neon Auth branch,
 * then reads the current user back through a session.
 *
 * Usage: npm run test:auth (against a disposable branch).
 */
import { randomUUID } from 'node:crypto';

import { createAuthClient } from '@neon/auth';
import { BetterAuthVanillaAdapter } from '@neon/auth/vanilla/adapters';
import { assertTestTarget } from './test-target.mjs';

const baseURL = process.env.NEON_AUTH_BASE_URL;
if (!baseURL) {
  console.error('NEON_AUTH_BASE_URL is missing. Run `neon deploy` first.');
  process.exit(1);
}
assertTestTarget({ authUrl: baseURL });

let sessionCookie = '';

const auth = createAuthClient(baseURL, {
  adapter: BetterAuthVanillaAdapter({
    fetchOptions: {
      headers: { origin: process.env.EXPO_PUBLIC_APP_ORIGIN ?? 'http://localhost:8081' },
      onSuccess: (ctx) => {
        const setCookies = ctx.response.headers.getSetCookie?.() ?? [];
        const raw = setCookies[0] ?? ctx.response.headers.get('set-cookie') ?? '';
        if (/session_token=/.test(raw)) {
          sessionCookie = raw.split(';')[0];
        }
      },
    },
  }),
});

const stamp = Date.now();
const email = `cinephile.test.${stamp}@example.com`;
const password = `Test-${randomUUID()}-Aa1!`;

const signup = await auth.signUp.email({
  email,
  password,
  name: 'Cinephile Test',
});

if (signup.error) {
  console.error('Sign-up failed:', signup.error.status, signup.error.message);
  process.exit(1);
}

if (!sessionCookie && signup.data?.token) {
  sessionCookie = `__Secure-neon-auth.session_token=${signup.data.token}`;
}

const session = await auth.getSession({
  fetchOptions: { headers: sessionCookie ? { cookie: sessionCookie } : {} },
});

if (session.error || !session.data?.user) {
  console.error('Session read failed:', session.error?.message ?? 'no user in session');
  process.exit(1);
}

if (session.data.user.id !== signup.data?.user?.id) {
  console.error('Session user does not match the signed-up user.');
  process.exit(1);
}

console.log(
  JSON.stringify(
    {
      ok: true,
      signedUp: {
        id: signup.data.user.id,
        email: signup.data.user.email,
        name: signup.data.user.name,
      },
      sessionUser: {
        id: session.data.user.id,
        email: session.data.user.email,
        name: session.data.user.name,
      },
    },
    null,
    2
  )
);
