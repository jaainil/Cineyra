import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { DELETE } from '@/app/api/account+api';
import { GET as getExport, POST as postExport } from '@/app/api/account/export+api';

const userId = '00000000-0000-4000-8000-000000000001';
const account = vi.hoisted(() => ({
  deleteAccount: vi.fn(async () => ({ authDeleted: true })),
  exportAccount: vi.fn(async () => ({ schemaVersion: 2 })),
}));
const limits = vi.hoisted(() => ({
  enforceRateLimit: vi.fn(async (_request: Request, _options: { name: string }): Promise<Response | null> => null),
}));
vi.mock('@/server/account', () => account);
vi.mock('@/server/rate-limit', () => limits);
vi.mock('@/server/auth', () => ({ requireRecentAuth: async () => ({ userId }) }));
vi.mock('@/server/db', () => ({ getSql: () => async () => [{ email: 'viewer@example.test' }] }));

const upstream = vi.fn();
const call = (handler: (request: Request) => Promise<Response>, method: string, body?: object) =>
  handler(new Request('https://example.test/api/account', { method, body: body && JSON.stringify(body) }));

beforeEach(() => {
  vi.stubEnv('NEON_AUTH_BASE_URL', 'https://auth.example.test');
  vi.stubGlobal('fetch', upstream);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  upstream.mockReset();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function signInAs(id: string) {
  upstream.mockResolvedValueOnce(Response.json({ user: { id } }, {
    headers: { 'set-cookie': '__Secure-neon-auth.session_token=temporary; Path=/; HttpOnly' },
  })).mockResolvedValueOnce(Response.json({ success: true }));
}

it('refuses export and deletion without a password', async () => {
  for (const response of [
    await call(DELETE, 'DELETE'), await call(postExport, 'POST', {}), getExport(),
  ]) {
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'reauth_required' });
  }
  expect(upstream).not.toHaveBeenCalled();
});

it('refuses a wrong password, another account and an unavailable check', async () => {
  upstream.mockResolvedValueOnce(Response.json({}, { status: 401 }));
  expect((await call(DELETE, 'DELETE', { password: 'wrong' })).status).toBe(403);

  signInAs('00000000-0000-4000-8000-000000000002');
  expect((await call(DELETE, 'DELETE', { password: 'right' })).status).toBe(403);

  upstream.mockRejectedValueOnce(new Error('offline'));
  expect((await call(DELETE, 'DELETE', { password: 'right' })).status).toBe(503);

  limits.enforceRateLimit.mockResolvedValueOnce(Response.json({}, { status: 429 }));
  expect((await call(DELETE, 'DELETE', { password: 'right' })).status).toBe(429);
  expect(account.deleteAccount).not.toHaveBeenCalled();
});

it('continues with the right password and closes the temporary session', async () => {
  signInAs(userId);
  expect((await call(postExport, 'POST', { password: 'right' })).status).toBe(200);
  expect(upstream.mock.calls[1]).toEqual(['https://auth.example.test/sign-out', expect.objectContaining({
    headers: expect.objectContaining({ cookie: '__Secure-neon-auth.session_token=temporary' }),
  })]);

  signInAs(userId);
  expect((await call(DELETE, 'DELETE', { password: 'right' })).status).toBe(200);
  expect(account.deleteAccount).toHaveBeenCalledWith(userId);
});
