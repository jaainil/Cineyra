/**
 * Shared API error classification.
 *
 * Routes should throw these (or upstream/DB errors recognised by `apiError`)
 * instead of hand-building inconsistent 404/500/503 responses. `apiError`
 * turns them into stable status codes and error codes.
 */

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly headers?: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    options: { cause?: unknown; headers?: Record<string, string> } = {}
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.headers = options.headers;
  }
}

export class UpstreamError extends Error {
  readonly service: string;
  /** HTTP status returned by the upstream, when one was received. */
  readonly upstreamStatus?: number;

  constructor(
    service: string,
    message: string,
    upstreamStatus?: number,
    options: { cause?: unknown } = {}
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'UpstreamError';
    this.service = service;
    this.upstreamStatus = upstreamStatus;
  }
}

export function badRequest(message: string, code = 'invalid_request') {
  return new HttpError(400, code, message);
}

export function notFound(message = 'Not found', code = 'not_found') {
  return new HttpError(404, code, message);
}

export function serviceUnavailable(
  message = 'Service temporarily unavailable. Please try again.',
  code = 'service_unavailable',
  options: { cause?: unknown; headers?: Record<string, string> } = {}
) {
  return new HttpError(503, code, message, options);
}

export function isUpstreamNotFound(error: unknown): boolean {
  return error instanceof UpstreamError && error.upstreamStatus === 404;
}

const UNAVAILABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ENETUNREACH',
  'EHOSTUNREACH',
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
  '53300', // too_many_connections
  '53400', // configuration_limit_exceeded
  '08000', // connection_exception
  '08001', // sqlclient_unable_to_establish_sqlconnection
  '08003', // connection_does_not_exist
  '08004', // sqlserver_rejected_establishment_of_sqlconnection
  '08006', // connection_failure
  '08007', // transaction_resolution_unknown
  '08P01', // protocol_violation
  '3D000', // invalid_catalog_name (database missing / not migrated)
]);

const UNAVAILABLE_MESSAGE =
  /DATABASE_URL is not configured|connection terminated|connection timeout|timeout expired|too many connections|connect ECONNREFUSED|server closed the connection|failed to fetch|fetch failed|network error/i;

/**
 * Detects transient database/infrastructure failures. Neon's HTTP driver
 * wraps low-level errors, so also inspect `cause` chains and error codes.
 */
export function isDatabaseUnavailable(error: unknown, depth = 0): boolean {
  if (!error || depth > 4) return false;
  if (typeof error !== 'object') return false;
  const record = error as {
    code?: unknown;
    message?: unknown;
    cause?: unknown;
  };
  if (typeof record.code === 'string') {
    if (UNAVAILABLE_CODES.has(record.code) || record.code.startsWith('08')) return true;
  }
  if (typeof record.message === 'string' && UNAVAILABLE_MESSAGE.test(record.message)) {
    return true;
  }
  if (record.cause && record.cause !== error) {
    return isDatabaseUnavailable(record.cause, depth + 1);
  }
  return false;
}
