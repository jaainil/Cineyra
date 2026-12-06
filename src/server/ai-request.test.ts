import { afterEach, expect, it, vi } from 'vitest';
import { MAX_AI_MEDIA_BYTES } from '@/constants/uploads';
import { readAiJson, readAiMedia } from '@/server/ai-request';
import { openRouterJson } from '@/server/openrouter';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('enforces the actual byte limit even when a body has no Content-Length', async () => {
  const request = new Request('https://example.test/ai', { method: 'POST', body: '{"text":"é"}' });
  expect(request.headers.get('content-length')).toBeNull();
  await expect(readAiJson(request, 12, new AbortController().signal)).rejects.toHaveProperty('status', 413);
});

it('rejects invalid media formats and accepts base64 in a supported format', () => {
  expect(readAiMedia('data:image/jpeg;base64,YQ==', 'image')).toBe('data:image/jpeg;base64,YQ==');
  expect(readAiMedia('data:image/svg+xml;base64,YQ==', 'image')).toBeNull();
  expect(readAiMedia('data:image/jpeg;base64,@@==', 'image')).toBeNull();
});

it('accepts the advertised media limit with JSON overhead below the hosting cap', async () => {
  const prefix = 'data:video/mp4;base64,';
  const video = prefix + Buffer.alloc(MAX_AI_MEDIA_BYTES).toString('base64');
  const body = JSON.stringify({ video });
  expect(Buffer.byteLength(body)).toBeLessThan(4_500_000);
  expect(readAiMedia(video, 'video')).toBe(video);
  const oversized = prefix + Buffer.alloc(MAX_AI_MEDIA_BYTES + 1).toString('base64');
  expect(() => readAiMedia(oversized, 'video')).toThrow(expect.objectContaining({ status: 413 }));
});

it('requests no data collection and does not resend a rejected payload', async () => {
  vi.stubEnv('OPENROUTER_API_KEY', 'fixture');
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    expect(JSON.parse(String(init.body)).provider).toMatchObject({ data_collection: 'deny' });
    expect(init.signal).toBeDefined();
    return Response.json({}, { status: 400 });
  });
  vi.stubGlobal('fetch', fetch);
  await expect(openRouterJson([{ role: 'user', content: 'fixture' }], {
    signal: new AbortController().signal, retryTransient: true,
  })).resolves.toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});
