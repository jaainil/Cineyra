import { acquireAiCall } from '@/server/ai-controls';
import { logWarn } from '@/server/log';

type ChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

/** True when the branch has Neon AI Gateway credentials. */
export function aiGatewayConfigured() {
  return process.env.NEON_AI_GATEWAY_ALLOW_USER_CONTENT === 'true'
    && !!process.env.NEON_AI_GATEWAY_BASE_URL && !!process.env.NEON_AI_GATEWAY_TOKEN;
}

/**
 * One JSON completion through Neon AI Gateway. Returns null when the gateway
 * is not configured or the request fails, so callers can fall back cleanly.
 */
export async function chatJson<T>(
  messages: ChatMessage[],
  options: { model?: string; temperature?: number; maxTokens?: number; signal: AbortSignal }
): Promise<T | null> {
  if (!aiGatewayConfigured()) return null;

  const base = process.env.NEON_AI_GATEWAY_BASE_URL!.replace(/\/$/, '');
  const token = process.env.NEON_AI_GATEWAY_TOKEN!;
  const model = options.model ?? process.env.NEON_AI_GATEWAY_MODEL ?? 'gpt-5-mini';
  const acquired = await acquireAiCall(model);
  if (!acquired.ok) {
    logWarn('ai.controls.blocked', { model, reason: acquired.reason });
    return null;
  }
  const { lease } = acquired;

  try {
    const response = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: options.temperature ?? 0.4,
        max_tokens: options.maxTokens ?? 600,
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.any([options.signal, AbortSignal.timeout(5000)]),
    });

    if (!response.ok) {
      if (response.status >= 500 || response.status === 429) await lease.failure();
      return null;
    }
    await lease.success();
    const data = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== 'string') return null;
    return JSON.parse(text) as T;
  } catch {
    if (options.signal.aborted) options.signal.throwIfAborted();
    await lease.failure();
    return null;
  } finally {
    await lease.release();
  }
}
