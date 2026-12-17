import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { UpstreamError } from '@/server/http-error';
import { getMovieDetail, getMovieSummary } from '@/server/tmdb';

type Call = {
  path: string;
  signal?: AbortSignal;
  resolve: (response: Response) => void;
  reject: (error: unknown) => void;
};

let calls: Call[] = [];

beforeEach(() => {
  calls = [];
  vi.stubEnv('TMDB_API_KEY', 'test-key');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const signal = init?.signal ?? undefined;
    return new Promise<Response>((resolve, reject) => {
      const call: Call = {
        path: new URL(String(input)).pathname,
        signal,
        resolve,
        reject,
      };
      calls.push(call);
      const onAbort = () => reject(signal?.reason ?? new Error('Aborted'));
      if (signal?.aborted) onAbort();
      else signal?.addEventListener('abort', onAbort, { once: true });
    });
  }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function moviePayload(id: number, title: string) {
  return {
    id,
    title,
    overview: '',
    poster_path: '/poster.jpg',
    release_date: '2024-01-01',
    vote_average: 8,
    vote_count: 100,
    popularity: 10,
    original_language: 'en',
  };
}

it('aborting one shared consumer does not cancel another request and does not poison the cache', async () => {
  const first = new AbortController();
  const second = new AbortController();
  const firstResult = getMovieSummary(9101, first.signal).catch((error) => error);
  const secondResult = getMovieSummary(9101, second.signal);

  await vi.waitFor(() => expect(calls).toHaveLength(1));
  first.abort(new Error('first caller left'));
  const error = await firstResult;
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).toBe('first caller left');
  expect(calls[0].signal?.aborted).toBe(false);

  calls[0].resolve(Response.json(moviePayload(9101, 'Shared Film')));
  const movie = await secondResult;
  expect(movie.title).toBe('Shared Film');
  expect(calls).toHaveLength(1);
});

it('cancels the upstream fetch only after every consumer aborts', async () => {
  const first = new AbortController();
  const second = new AbortController();
  const firstResult = getMovieSummary(9102, first.signal).catch((error) => error);
  const secondResult = getMovieSummary(9102, second.signal).catch((error) => error);

  await vi.waitFor(() => expect(calls).toHaveLength(1));
  first.abort(new Error('first gone'));
  expect(calls[0].signal?.aborted).toBe(false);
  second.abort(new Error('second gone'));
  await vi.waitFor(() => expect(calls[0].signal?.aborted).toBe(true));
  await Promise.all([firstResult, secondResult]);

  // An aborted read is not negative-cached: the next caller retries upstream.
  const retry = getMovieSummary(9102);
  await vi.waitFor(() => expect(calls).toHaveLength(2));
  calls[1].resolve(Response.json(moviePayload(9102, 'Recovered Film')));
  expect((await retry).title).toBe('Recovered Film');
});

it('distinguishes confirmed upstream 404 from outage for detail reads', async () => {
  const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
  const missing = getMovieDetail(9104);
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  calls[0].resolve(Response.json({}, { status: 404 }));
  await expect(missing).resolves.toBeNull();

  // Replayed from the negative cache with the original 404 status.
  await expect(getMovieDetail(9104)).resolves.toBeNull();
  expect(calls).toHaveLength(1);

  const outage = getMovieDetail(9103);
  await vi.waitFor(() => expect(calls).toHaveLength(2));
  calls[1].resolve(Response.json({}, { status: 503 }));
  const rejection = await outage.catch((error) => error);
  expect(rejection).toBeInstanceOf(UpstreamError);
  expect(rejection).toMatchObject({ upstreamStatus: 503 });
  expect(errorLog).not.toHaveBeenCalled();
});
