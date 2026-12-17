import { HttpError, UpstreamError, isDatabaseUnavailable } from '@/server/http-error';

type LogFields = Record<string, unknown>;

const SENSITIVE_KEY =
  /^(?:.*(?:password|passwd|secret|authorization|cookie|jwt|email|apikey|api_key))$|^(?:token|access[_-]?token|refresh[_-]?token|session[_-]?token|id[_-]?token|auth[_-]?token)$/i;
const MAX_STRING = 4000;

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const BEARER_PATTERN = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/-]+=*/gi;
const QUERY_SECRET_PATTERN =
  /([?&](?:token|key|api_key|apikey|password|secret|auth|code|access_token)=)[^&#\s]+/gi;
const CONNECTION_STRING_PATTERN =
  /\b((?:postgres(?:ql)?|redis(?:s)?|https?):\/\/)([^:@/\s]+):([^@/\s]+)@/gi;

export function redactString(value: string): string {
  const redacted = value
    .replace(CONNECTION_STRING_PATTERN, '$1[redacted]@')
    .replace(EMAIL_PATTERN, '[redacted-email]')
    .replace(JWT_PATTERN, '[redacted-token]')
    .replace(BEARER_PATTERN, '$1 [redacted]')
    .replace(QUERY_SECRET_PATTERN, '$1[redacted]');
  return redacted.length > MAX_STRING ? `${redacted.slice(0, MAX_STRING)}…` : redacted;
}

/** Recursively removes credentials and personal identifiers before logging. */
export function redact(value: unknown, depth = 0, seen?: WeakSet<object>): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactString(value);
  if (typeof value !== 'object') return value;
  if (depth > 5) return '[truncated]';
  const visited = seen ?? new WeakSet<object>();
  if (visited.has(value as object)) return '[circular]';
  visited.add(value as object);
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redact(item, depth + 1, visited));
  }
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    result[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : redact(item, depth + 1, visited);
  }
  return result;
}

function write(level: 'info' | 'warn' | 'error', event: string, fields: LogFields = {}) {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...(redact(fields) as LogFields),
  });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export function logInfo(event: string, fields?: LogFields) {
  write('info', event, fields);
}

export function logWarn(event: string, fields?: LogFields) {
  write('warn', event, fields);
}

export function logError(event: string, error: unknown, fields: LogFields = {}) {
  write('error', event, {
    ...fields,
    message: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined,
  });
}

export function getRequestId(request?: Request) {
  const header = request?.headers.get('x-request-id')?.trim();
  if (header && header.length <= 120) return header;
  try {
    return globalThis.crypto.randomUUID();
  } catch {
    return `req_${Date.now().toString(36)}`;
  }
}

/**
 * Classifies and logs an API failure.
 *
 * - Explicit `HttpError`s keep their status/code (validation 400, not found 404).
 * - Upstream (TMDB) and database availability failures become retryable 503s.
 * - Unknown failures stay generic 500s with a request id for correlation.
 */
export function apiError(request: Request, event: string, error: unknown) {
  const requestId = getRequestId(request);

  if (error instanceof HttpError) {
    const headers: Record<string, string> = {
      'Cache-Control': 'no-store',
      ...error.headers,
    };
    if (error.status >= 500) {
      logError(event, error, { requestId, code: error.code, status: error.status });
      return Response.json(
        { error: error.message, code: error.code, requestId },
        { status: error.status, headers }
      );
    }
    logWarn(event, {
      requestId,
      code: error.code,
      status: error.status,
      message: redactString(error.message),
    });
    return Response.json({ error: error.message, code: error.code }, { status: error.status, headers });
  }

  if (error instanceof UpstreamError) {
    if (error.upstreamStatus === 404) {
      logWarn(event, {
        requestId,
        code: 'not_found',
        service: error.service,
        status: 404,
        message: redactString(error.message),
      });
      return Response.json(
        { error: 'Not found', code: 'not_found' },
        { status: 404, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    logError(event, error, {
      requestId,
      code: 'service_unavailable',
      status: 503,
      classification: 'upstream',
      service: error.service,
    });
    return Response.json(
      { error: 'Service temporarily unavailable. Please try again.', code: 'service_unavailable', requestId },
      { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' } }
    );
  }

  if (isDatabaseUnavailable(error)) {
    logError(event, error, {
      requestId,
      code: 'service_unavailable',
      status: 503,
      classification: 'database',
    });
    return Response.json(
      { error: 'Service temporarily unavailable. Please try again.', code: 'service_unavailable', requestId },
      { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' } }
    );
  }

  logError(event, error, { requestId });
  return Response.json(
    { error: 'Something went wrong. Please try again.', code: 'internal_error', requestId },
    { status: 500, headers: { 'Cache-Control': 'no-store' } }
  );
}
