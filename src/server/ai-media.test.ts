import { afterEach, expect, it, vi } from 'vitest';

import { POST as importReel } from '@/app/api/ai/reel+api';
import { POST as scanTicket } from '@/app/api/ai/ticket+api';
import { reelVideoMimeType } from '@/constants/uploads';

vi.mock('@/server/auth', () => ({ getUserId: async () => 'test-viewer' }));
vi.mock('@/server/rate-limit', () => ({
  enforceRateLimit: async () => null,
  enforceAiQuota: async () => null,
  refundAiQuota: async () => undefined,
}));

function request(body: object) {
  return new Request('https://example.test/api/ai', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

function completion(data: object) {
  return Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('reads a title directly from an unlabelled ticket and keeps the other screening details', async () => {
  vi.stubEnv('OPENROUTER_API_KEY', 'test-key');
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    expect(body.models[0]).toBe('xiaomi/mimo-v2.6-flash');
    expect(body.models).toHaveLength(2);
    expect(body.reasoning).toEqual({ enabled: false });
    expect(body.messages[1].content[1].image_url.url).toBe('data:image/jpeg;base64,YQ==');
    return completion({ title: 'Fast X (IMAX)', cinema: 'Grand Cinema', date: '2023-05-22', seats: 'J12' });
  }));
  const response = await scanTicket(request({ image: 'data:image/jpeg;base64,YQ==' }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    ticket: { title: 'Fast X', cinema: 'Grand Cinema', date: '2023-05-22', seats: 'J12', location: '', screen: '', time: '' },
    source: 'ai',
  });
});

it('sends the whole video and uses TMDB IDs, with conflicting years left for review', async () => {
  vi.stubEnv('OPENROUTER_API_KEY', 'test-key');
  vi.stubEnv('TMDB_API_KEY', 'test-tmdb');
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init: RequestInit) => {
    const target = new URL(url);
    if (target.hostname === 'openrouter.ai') {
      const body = JSON.parse(String(init.body));
      expect(body.models).toEqual(['google/gemini-3.1-flash-lite', 'qwen/qwen3.8-omni-flash']);
      expect(body.messages[1].content[1].video_url.url).toBe('data:video/mov;base64,YQ==');
      return completion({
        summary: 'The reel recommends two films.',
        titles: [{ title: 'The Test Film (2006)' }, { title: 'Original Test Title', year: 2021, id: 999 }],
      });
    }

    const results = target.searchParams.get('query') === 'The Test Film'
      ? [{ id: 101, title: 'The Test Film', release_date: '2005-06-01' }]
      : [{ id: 202, title: 'Localised Test Title', original_title: 'Original Test Title', release_date: '2021-05-01' }];
    return Response.json({ results });
  }));
  const response = await importReel(request({ video: 'data:video/quicktime;base64,YQ==' }));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    movies: [{ id: 202, title: 'Localised Test Title' }],
    summary: 'The reel recommends two films.',
    unresolved: [{ title: 'The Test Film', year: 2006, candidates: [{ id: 101 }] }],
  });
});

it('does not report cached fallback films as TMDB-verified when the catalog is down', async () => {
  vi.stubEnv('OPENROUTER_API_KEY', 'test-key');
  vi.stubEnv('TMDB_API_KEY', 'test-tmdb');
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
    if (new URL(url).hostname === 'openrouter.ai') {
      return completion({ titles: [{ title: 'Inception', year: 2010 }] });
    }
    return new Response(null, { status: 503 });
  }));
  const response = await importReel(request({ image: 'data:image/jpeg;base64,YQ==' }));
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ code: 'catalog_unavailable' });
});

it('recognizes iOS QuickTime and files with missing MIME metadata', () => {
  expect(reelVideoMimeType('video/quicktime')).toBe('video/mov');
  expect(reelVideoMimeType('application/octet-stream', 'reel.MP4')).toBe('video/mp4');
  expect(reelVideoMimeType('video/webm; codecs=vp9,opus')).toBe('video/webm');
});
