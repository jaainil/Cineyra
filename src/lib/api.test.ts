import { afterEach, expect, it, vi } from 'vitest';

import { api, subscribeToApiMutations } from '@/lib/api';

const auth = vi.hoisted(() => ({
  authSessionVersion: vi.fn(() => 0),
  getAuthToken: vi.fn(async () => 'fixture-token'),
  refreshAuthToken: vi.fn(async () => 'fresh-token'),
}));
vi.mock('@/lib/auth-client', () => auth);
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

afterEach(() => {
  auth.authSessionVersion.mockReset();
  auth.getAuthToken.mockClear();
  auth.refreshAuthToken.mockClear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('does not retry or publish a write after the account session changes', async () => {
  const fetch = vi.fn(async () => {
    auth.authSessionVersion.mockReturnValue(1);
    return Response.json({ error: 'Expired session' }, { status: 401 });
  });
  vi.stubGlobal('fetch', fetch);
  const listener = vi.fn();
  const unsubscribe = subscribeToApiMutations(listener);
  try {
    await expect(api('/api/library', { method: 'POST' })).rejects.toThrow('Your session changed');
    expect(auth.refreshAuthToken).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(listener).not.toHaveBeenCalled();
  } finally {
    unsubscribe();
  }
});

it('keeps the deadline active while reading the response body', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(async (_url: string, { signal }: RequestInit) => ({
    ok: true, status: 200,
    text: () => new Promise<string>((_, reject) => {
      signal?.addEventListener('abort', () => reject(new Error('Body stopped')), { once: true });
    }),
  }));
  vi.stubGlobal('fetch', fetch);
  const result = expect(api('/api/test', { method: 'POST', timeoutMs: 50 })).rejects.toMatchObject({ status: 0 });
  await vi.advanceTimersByTimeAsync(50);
  await result;
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('does not retry a cancelled read', async () => {
  const controller = new AbortController();
  const fetch = vi.fn(async () => {
    controller.abort();
    throw new Error('Request stopped');
  });
  vi.stubGlobal('fetch', fetch);
  await expect(api('/api/search', { signal: controller.signal })).rejects.toThrow('cancelled');
  expect(fetch).toHaveBeenCalledTimes(1);
});
