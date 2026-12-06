import { CLOUD_CHAT_MODEL } from '@/constants/ai';
import { logError, logInfo, logWarn } from '@/server/log';

type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
  | { type: 'video_url'; video_url: { url: string } };

type ChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
};

const MEDIA_MODELS = {
  image: [CLOUD_CHAT_MODEL, 'google/gemini-3.1-flash-lite'],
  // The exact endpoint matters: some MiMo providers receive frames without
  // the soundtrack. Both of these routes read embedded audio as well as frames.
  video: ['google/gemini-3.1-flash-lite', 'qwen/qwen3.8-omni-flash'],
} as const;

export function openRouterConfigured() {
  return !!process.env.OPENROUTER_API_KEY;
}

export function resolveCloudModel() {
  return CLOUD_CHAT_MODEL;
}

function parseJson<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Cloud JSON completion through OpenRouter. Cheap models only, so the app
 * stays predictable. Returns null when the key is missing or the call fails.
 */
export async function openRouterJson<T>(
  messages: ChatMessage[],
  options: {
    temperature?: number;
    maxTokens?: number;
    signal: AbortSignal;
    media?: keyof typeof MEDIA_MODELS;
    retryTransient?: boolean;
    /** Caller deadline (epoch ms); attempts are budgeted against it. */
    deadlineAt?: number;
  }
): Promise<{ data: T; model: string } | null> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return null;

  const models = options.media ? MEDIA_MODELS[options.media] : undefined;
  const model = models?.[0] ?? resolveCloudModel();
  const reasoningModel = model.includes('inkling');
  const maxTokens = reasoningModel
    ? Math.max(options.maxTokens ?? 0, 2500)
    : options.maxTokens ?? 600;
  const body = {
    ...(models ? { models, reasoning: { enabled: false } } : { model }),
    messages,
    temperature: options.temperature ?? 0.4,
    max_tokens: maxTokens,
    response_format: { type: 'json_object' as const },
    provider: { require_parameters: true, data_collection: 'deny' },
  };

  async function request(signal: AbortSignal) {
    return fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${key}`,
        'content-type': 'application/json',
        'HTTP-Referer': process.env.OPENROUTER_SITE_URL ?? 'https://cineyar.altctrlai.com',
        'X-Title': 'Cineyra',
      },
      body: JSON.stringify(body),
      signal,
    });
  }

  const started = Date.now();
  try {
    const attempts = options.retryTransient ? 2 : 1;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      options.signal.throwIfAborted();
      // Budget this attempt against the caller's deadline (reserving time
      // for post-AI work); never start a retry that cannot plausibly finish.
      const maxAttemptMs = options.media ? 34_000 : 5500;
      const reserveMs = options.media ? 4000 : 800;
      const remainingMs = options.deadlineAt ? options.deadlineAt - Date.now() : maxAttemptMs + reserveMs;
      if (remainingMs <= reserveMs) break;
      if (attempt > 0 && remainingMs < 2500) break;
      const attemptTimeout = Math.min(maxAttemptMs, remainingMs - reserveMs);
      let response: Response;
      try {
        response = await request(AbortSignal.any([options.signal, AbortSignal.timeout(attemptTimeout)]));
      } catch (error) {
        options.signal.throwIfAborted();
        logError('ai.openrouter.request', error, { model, attempt: attempt + 1 });
        // A timed-out upload may already be processing. Don't submit it again.
        return null;
      }

      if (!response.ok) {
        const retryAfter = response.headers.get('retry-after');
        logWarn('ai.openrouter.http', {
          model,
          status: response.status,
          attempt: attempt + 1,
          latencyMs: Date.now() - started,
        });
        void response.body?.cancel().catch(() => {});
        if (retryAfter || ![502, 503, 504].includes(response.status)) return null;
        // Small jittered backoff before the transient retry.
        await new Promise((resolve) => setTimeout(resolve, 250 + Math.random() * 250));
        continue;
      }

      const data = (await response.json()) as {
        model?: string;
        choices?: { finish_reason?: string; message?: { content?: string } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const servedModel = data.model ?? model;
      const choice = data.choices?.[0];
      const text = choice?.finish_reason === 'length' ? undefined : choice?.message?.content;
      if (typeof text !== 'string') {
        logWarn('ai.openrouter.empty', { model: servedModel, attempt: attempt + 1, finishReason: choice?.finish_reason });
        return null;
      }
      const parsed = parseJson<T>(text);
      if (parsed) {
        logInfo('ai.openrouter.chat', {
          model: servedModel,
          ok: true,
          attempt: attempt + 1,
          latencyMs: Date.now() - started,
          promptTokens: data.usage?.prompt_tokens,
          completionTokens: data.usage?.completion_tokens,
        });
        return { data: parsed, model: servedModel };
      }
      logWarn('ai.openrouter.parse', { model, attempt: attempt + 1 });
      return null;
    }
    logWarn('ai.openrouter.failed', { model, latencyMs: Date.now() - started });
    return null;
  } catch (error) {
    options.signal.throwIfAborted();
    logError('ai.openrouter.unexpected', error, { model, latencyMs: Date.now() - started });
    return null;
  }
}
