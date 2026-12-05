/**
 * Bounded JSON body reader for non-AI routes.
 *
 * `request.json()` reads the entire body before any validation, so without a
 * cap an unauthenticated client can POST a multi-hundred-MB body to e.g.
 * /api/auth/sign-in and OOM the function instance. This streams the body and
 * rejects as soon as the byte limit is exceeded.
 *
 * Usage:
 *   const parsed = await parseJsonBody(request);
 *   if (!parsed.ok) return parsed.response; // 413 oversize
 *   const body = parsed.body; // null when the JSON was malformed/empty
 */

export const MAX_JSON_BYTES = 64 * 1024;

type Parsed<T> = { ok: true; body: T | null } | { ok: false; response: Response };

function payloadTooLarge() {
  return Response.json(
    { error: 'Request body is too large.', code: 'payload_too_large' },
    { status: 413, headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function parseJsonBody<T = Record<string, unknown>>(
  request: Request,
  maxBytes: number = MAX_JSON_BYTES,
): Promise<Parsed<T>> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, response: payloadTooLarge() };
  }

  let text: string;
  if (request.body) {
    const reader = request.body.getReader();
    const decoder = new TextDecoder();
    let length = 0;
    let out = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > maxBytes) {
          await reader.cancel().catch(() => {});
          return { ok: false, response: payloadTooLarge() };
        }
        out += decoder.decode(value, { stream: true });
      }
      out += decoder.decode();
    } finally {
      reader.releaseLock();
    }
    text = out;
  } else {
    text = await request.text();
    if (text.length > maxBytes) return { ok: false, response: payloadTooLarge() };
  }

  if (!text.trim()) return { ok: true, body: null };
  try {
    return { ok: true, body: JSON.parse(text) as T };
  } catch {
    return { ok: true, body: null };
  }
}
