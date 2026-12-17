import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  HttpError,
  UpstreamError,
  isDatabaseUnavailable,
  isUpstreamNotFound,
  serviceUnavailable,
  badRequest,
  notFound,
} from '@/server/http-error';
import { apiError } from '@/server/log';

function request(id = 'req-test') {
  return new Request('https://example.test/api/test', {
    headers: { 'x-request-id': id },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('http error helpers', () => {
  it('recognises upstream 404s and nested database availability failures', () => {
    expect(isUpstreamNotFound(new UpstreamError('tmdb', 'missing', 404))).toBe(true);
    expect(isUpstreamNotFound(new UpstreamError('tmdb', 'outage', 503))).toBe(false);
    expect(isUpstreamNotFound(new Error('missing'))).toBe(false);

    expect(isDatabaseUnavailable(Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }))).toBe(true);
    expect(isDatabaseUnavailable(new Error('outer', {
      cause: Object.assign(new Error('inner'), { code: '57P01' }),
    }))).toBe(true);
    expect(isDatabaseUnavailable(new Error('outer', {
      cause: new Error('connection terminated unexpectedly'),
    }))).toBe(true);
    expect(isDatabaseUnavailable(new Error('invalid input syntax'))).toBe(false);
  });

  it('builds typed errors with status, code and optional headers', () => {
    expect(badRequest('Bad page', 'invalid_page')).toMatchObject({ status: 400, code: 'invalid_page' });
    expect(notFound()).toMatchObject({ status: 404, code: 'not_found' });
    expect(serviceUnavailable('Later', 'later', { headers: { 'Retry-After': '9' } }))
      .toMatchObject({ status: 503, code: 'later', headers: { 'Retry-After': '9' } });
  });
});

describe('apiError classification', () => {
  it('keeps explicit HttpError status/code and never leaks stack traces', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const validation = apiError(request(), 'test.validation', new HttpError(400, 'invalid_page', 'Invalid page'));
    expect(validation.status).toBe(400);
    expect(validation.headers.get('cache-control')).toBe('no-store');
    expect(await validation.json()).toEqual({ error: 'Invalid page', code: 'invalid_page' });

    const custom = apiError(
      request(),
      'test.custom',
      new HttpError(429, 'rate_limited', 'Slow down', { headers: { 'Retry-After': '30' } })
    );
    expect(custom.status).toBe(429);
    expect(custom.headers.get('retry-after')).toBe('30');
    expect(await custom.json()).toEqual({ error: 'Slow down', code: 'rate_limited' });

    const server = apiError(request('req-503'), 'test.server', new HttpError(503, 'maintenance', 'Maintenance'));
    expect(server.status).toBe(503);
    expect(await server.json()).toEqual({
      error: 'Maintenance',
      code: 'maintenance',
      requestId: 'req-503',
    });
  });

  it('maps upstream 404 to 404 and upstream outages to a retryable 503', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const missing = apiError(request(), 'test.notFound', new UpstreamError('tmdb', 'missing', 404));
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'Not found', code: 'not_found' });

    const outage = apiError(request('req-outage'), 'test.outage', new UpstreamError('tmdb', 'failed', 500));
    expect(outage.status).toBe(503);
    expect(outage.headers.get('retry-after')).toBe('5');
    expect(await outage.json()).toEqual({
      error: 'Service temporarily unavailable. Please try again.',
      code: 'service_unavailable',
      requestId: 'req-outage',
    });
  });

  it('maps database availability failures to 503 and unknown failures to a generic 500', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const db = apiError(
      request('req-db'),
      'test.database',
      Object.assign(new Error('connect ECONNREFUSED 10.0.0.1'), { code: 'ECONNREFUSED' })
    );
    expect(db.status).toBe(503);
    expect(db.headers.get('retry-after')).toBe('5');
    expect((await db.json()).code).toBe('service_unavailable');

    const unknown = apiError(request('req-unknown'), 'test.unknown', new Error('secret internal detail'));
    expect(unknown.status).toBe(500);
    const body = await unknown.json();
    expect(body).toEqual({
      error: 'Something went wrong. Please try again.',
      code: 'internal_error',
      requestId: 'req-unknown',
    });
    expect(JSON.stringify(body)).not.toContain('secret internal detail');
    expect(errors).toHaveBeenCalled();
  });
});
