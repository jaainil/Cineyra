import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { resetAiControlsForTests } from '@/server/ai-controls';
import { openRouterJson } from '@/server/openrouter';

beforeEach(() => {
  resetAiControlsForTests();
  vi.stubEnv('OPENROUTER_API_KEY', 'fixture');
  vi.stubEnv('AI_GLOBAL_DAILY_LIMIT', '100');
  vi.stubEnv('AI_MODEL_DAILY_LIMIT', '100');
  vi.stubEnv('AI_MAX_CONCURRENT', '4');
  vi.stubEnv('AI_CIRCUIT_FAILURE_THRESHOLD', '5');
  vi.stubEnv('AI_CIRCUIT_COOLDOWN_SECONDS', '60');
});

afterEach(() => {
  resetAiControlsForTests();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function okResponse() {
  return Response.json({
    model: 'xiaomi/mimo-v2.6-flash',
    choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }],
  });
}

const messages = [{ role: 'user' as const, content: 'fixture' }];

it('blocks calls after the shared global daily budget is spent', async () => {
  vi.stubEnv('AI_GLOBAL_DAILY_LIMIT', '1');
  const fetch = vi.fn(async () => okResponse());
  vi.stubGlobal('fetch', fetch);
  const signal = new AbortController().signal;

  await expect(openRouterJson(messages, { signal })).resolves.toMatchObject({ data: { ok: true } });
  await expect(openRouterJson(messages, { signal })).resolves.toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('blocks calls after the per-model daily budget is spent', async () => {
  vi.stubEnv('AI_MODEL_DAILY_LIMIT', '1');
  const fetch = vi.fn(async () => okResponse());
  vi.stubGlobal('fetch', fetch);
  const signal = new AbortController().signal;

  await expect(openRouterJson(messages, { signal })).resolves.toMatchObject({ data: { ok: true } });
  await expect(openRouterJson(messages, { signal })).resolves.toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('caps concurrent AI requests', async () => {
  vi.stubEnv('AI_MAX_CONCURRENT', '1');
  let resolveFetch: ((value: Response) => void) | undefined;
  const fetch = vi.fn(() => new Promise<Response>((resolve) => {
    resolveFetch = resolve;
  }));
  vi.stubGlobal('fetch', fetch);
  const signal = new AbortController().signal;

  const first = openRouterJson(messages, { signal });
  await expect(openRouterJson(messages, { signal })).resolves.toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
  resolveFetch?.(okResponse());
  await expect(first).resolves.toMatchObject({ data: { ok: true } });
});

it('opens the circuit breaker after repeated upstream failures', async () => {
  vi.stubEnv('AI_CIRCUIT_FAILURE_THRESHOLD', '2');
  const fetch = vi.fn(async () => {
    throw new Error('upstream unavailable');
  });
  vi.stubGlobal('fetch', fetch);
  const signal = new AbortController().signal;

  await expect(openRouterJson(messages, { signal })).resolves.toBeNull();
  await expect(openRouterJson(messages, { signal })).resolves.toBeNull();
  await expect(openRouterJson(messages, { signal })).resolves.toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});
