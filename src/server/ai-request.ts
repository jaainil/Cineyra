import { AI_MEDIA_LIMIT_LABEL, MAX_AI_MEDIA_BASE64, MAX_AI_MEDIA_BYTES } from '@/constants/uploads';
import { getUserId, unauthorized } from '@/server/auth';
import { apiError } from '@/server/log';
import { enforceAiQuota, enforceRateLimit, refundAiQuota } from '@/server/rate-limit';

const AI_DEADLINE_MS = 12_000;
const AI_MEDIA_DEADLINE_MS = 44_000;

export function msUntil(deadlineAt: number) {
  return deadlineAt - Date.now();
}

export function aiError(status: number, code: string, error: string) {
  return Response.json({ code, error }, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function readAiJson(request: Request, limit: number, signal: AbortSignal) {
  if (Number(request.headers.get('content-length')) > limit) {
    throw aiError(413, 'payload_too_large', 'The upload is too large.');
  }
  if (!request.body) throw aiError(400, 'invalid_input', 'Expected a JSON object.');

  const reader = request.body.getReader();
  const cancel = () => void reader.cancel().catch(() => {});
  const decoder = new TextDecoder();
  let length = 0;
  let text = '';
  signal.addEventListener('abort', cancel, { once: true });
  try {
    signal.throwIfAborted();
    while (true) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        cancel();
        throw aiError(413, 'payload_too_large', 'The upload is too large.');
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }

  try {
    const value: unknown = JSON.parse(text + decoder.decode());
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    // Malformed JSON is a client error.
  }
  throw aiError(400, 'invalid_input', 'Expected a JSON object.');
}

export function readAiMedia(value: unknown, kind: 'image' | 'video') {
  if (typeof value !== 'string') return null;
  const prefix = kind === 'image'
    ? /^data:image\/(?:jpeg|png|webp|gif);base64,/
    : /^data:video\/(?:mp4|mov|quicktime|webm);base64,/;
  const match = prefix.exec(value);
  if (!match) return null;
  const encoded = value.slice(match[0].length);
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
  if (encoded.length > MAX_AI_MEDIA_BASE64 || encoded.length * 0.75 - padding > MAX_AI_MEDIA_BYTES) {
    throw aiError(413, 'payload_too_large', `Choose a file no larger than ${AI_MEDIA_LIMIT_LABEL}.`);
  }
  if (!encoded.length || encoded.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return null;
  return kind === 'video' ? value.replace(/^data:video\/quicktime;/, 'data:video/mov;') : value;
}

export function withinAiDeadline<T>(task: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    void task.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

type AiRequest = {
  body: Record<string, unknown>;
  signal: AbortSignal;
  /** Epoch ms when the route deadline hits; budget post-AI work against this. */
  deadlineAt: number;
  charge: () => Promise<Response | null>;
  /** Refund a charged quota slot (use when timing out before producing a result). */
  refund: () => Promise<void>;
};

export function aiRoute(
  route: string,
  options: { hourly: number; daily: number; media?: boolean },
  handle: (context: AiRequest) => Promise<Response>,
) {
  return async function POST(request: Request) {
    const startedAt = Date.now();
    const duration = options.media ? AI_MEDIA_DEADLINE_MS : AI_DEADLINE_MS;
    const deadlineAt = startedAt + duration;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(duration)]);
    async function run() {
      const userId = await getUserId(request);
      if (!userId) return unauthorized();
      signal.throwIfAborted();
      const limited = await enforceRateLimit(request, {
        name: `ai-${route}`, limit: options.hourly, windowSeconds: 3600, userId, failClosed: true,
      });
      if (limited) return limited;
      const body = await readAiJson(request, options.media ? MAX_AI_MEDIA_BASE64 + 4096 : 16_384, signal);
      let charged = false;
      let refunded = false;
      return handle({
        body,
        signal,
        deadlineAt,
        async charge() {
          signal.throwIfAborted();
          const result = await enforceAiQuota(userId, route, options.daily);
          signal.throwIfAborted();
          if (!result) charged = true;
          return result;
        },
        async refund() {
          if (!charged || refunded) return;
          refunded = true;
          await refundAiQuota(userId, route);
        },
      });
    }
    try {
      const response = await withinAiDeadline(run(), signal);
      response.headers.set('Cache-Control', 'no-store');
      return response;
    } catch (error) {
      if (signal.aborted) return aiError(504, 'ai_timeout', 'This is taking too long. Please try again.');
      if (error instanceof Response) return error;
      return apiError(request, `ai.${route}`, error);
    }
  };
}
