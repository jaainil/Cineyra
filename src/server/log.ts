type LogFields = Record<string, unknown>;

function write(level: 'info' | 'warn' | 'error', event: string, fields: LogFields = {}) {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...fields,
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

/** Generic 500 for API routes; logs the real error and returns a request id. */
export function apiError(request: Request, event: string, error: unknown) {
  const requestId = getRequestId(request);
  logError(event, error, { requestId });
  return Response.json(
    { error: 'Something went wrong. Please try again.', requestId },
    { status: 500, headers: { 'Cache-Control': 'no-store' } }
  );
}
