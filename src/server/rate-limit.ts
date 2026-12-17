import { createHmac } from 'node:crypto';

import { Ratelimit } from '@upstash/ratelimit';

import { getRedis } from '@/lib/redis';
import { getSql } from '@/server/db';
import { logError, logWarn } from '@/server/log';

/**
 * Best-effort client identity for public routes behind a proxy/CDN.
 *
 * The first X-Forwarded-For entry is client-controlled (anyone can send a
 * rotating fake value and get a fresh rate-limit bucket per request), so it
 * must never be trusted. This app deploys on Vercel, whose edge sets
 * `x-real-ip` itself and overwrites any client-sent value — that header is
 * the trusted source. Otherwise use the LAST XFF entry, the one appended by
 * the nearest trusted proxy. (`cf-connecting-ip` is deliberately not read:
 * this origin is not behind Cloudflare, so the header would simply be an
 * attacker-controlled passthrough that mints a fresh bucket per request.)
 */
export function clientIp(request: Request) {
  const forwarded = request.headers.get('x-forwarded-for');
  const lastHop = forwarded?.split(',').at(-1);
  const value = (request.headers.get('x-real-ip') ?? lastHop ?? '').trim();
  return value.slice(0, 80) || 'unknown';
}

function retryAfter(startsAt: number, windowSeconds: number) {
  return Math.max(1, Math.ceil((startsAt + windowSeconds * 1000 - Date.now()) / 1000));
}

/**
 * Rate-limit buckets never store raw identifiers. IPv6 addresses, user agents
 * and accidental email-shaped values are HMAC-hashed before they reach Redis
 * or PostgreSQL, so the backend cannot leak identities from its counters.
 */
export function hashRateLimitIdentifier(kind: 'ip' | 'user', value: string) {
  const secret =
    process.env.RATE_LIMIT_HMAC_SECRET ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    'cineyra-dev-rate-limit-secret';
  return createHmac('sha256', secret)
    .update(`${kind}:${value}`)
    .digest('hex')
    .slice(0, 32);
}

export function rateLimited(retry: number, message = 'Too many requests. Try again in a moment.', code = 'rate_limited') {
  return Response.json(
    { error: message, code },
    {
      status: 429,
      headers: {
        'Retry-After': String(retry),
        'Cache-Control': 'no-store',
      },
    }
  );
}

type LimitResult = { allowed: boolean; count: number; resetIn: number };

/** Atomic fixed-window counter shared by every server instance (fallback path). */
async function consumeBucket(bucket: string, limit: number, windowSeconds: number): Promise<LimitResult> {
  const sql = getSql();
  const rows = await sql`
    insert into public.rate_limits (bucket, window_start, count)
    values (
      ${bucket},
      to_timestamp(floor(extract(epoch from now()) / (${windowSeconds})::double precision) * (${windowSeconds})::double precision),
      1
    )
    on conflict (bucket, window_start) do update set count = public.rate_limits.count + 1
    returning count, window_start
  `;
  const row = rows[0] as { count?: number; window_start?: string | Date } | undefined;
  const count = Number(row?.count ?? 1);
  const startsAt = row?.window_start ? new Date(row.window_start).getTime() : Date.now();
  return { allowed: count <= limit, count, resetIn: retryAfter(startsAt, windowSeconds) };
}

type Limiter = InstanceType<typeof Ratelimit>;
const limiters = new Map<string, Limiter>();

function getLimiter(name: string, limit: number, windowSeconds: number): Limiter | null {
  const redis = getRedis();
  if (!redis) return null;
  const cacheKey = `${name}:${limit}:${windowSeconds}`;
  let limiter = limiters.get(cacheKey);
  if (!limiter) {
    limiter = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(limit, `${windowSeconds} s`),
      prefix: `cineyra:rl:${name}`,
      timeout: 2000,
    });
    limiters.set(cacheKey, limiter);
  }
  return limiter;
}

/**
 * Returns a 429 response when the caller is over the limit, otherwise null.
 *
 * Upstash Redis handles normal production traffic so individual requests do
 * not write to PostgreSQL. If Redis is configured but unavailable we fall back
 * to the atomic PostgreSQL counter; if both fail, abuse-critical buckets
 * (`failClosed`: sign-in attempts, AI quotas) deny instead of silently removing
 * throttling.
 */
export async function enforceRateLimit(
  request: Request,
  options: {
    name: string;
    limit: number;
    windowSeconds: number;
    userId?: string | null;
    failClosed?: boolean;
  }
) {
  const kind = options.userId ? 'user' : 'ip';
  const rawIdentity = options.userId ? options.userId : clientIp(request);
  const identity = hashRateLimitIdentifier(kind, rawIdentity);
  const bucket = `${options.name}:${kind}:${identity}`.slice(0, 240);

  const limiter = getLimiter(options.name, options.limit, options.windowSeconds);
  if (limiter) {
    try {
      const result = await limiter.limit(identity);
      if (result.reason === 'timeout') throw new Error('rate limit request timed out');
      if (!result.success) {
        const resetIn = Math.max(1, Math.ceil((result.reset - Date.now()) / 1000));
        return rateLimited(resetIn);
      }
      return null;
    } catch (error) {
      logWarn('rate-limit.redis', {
        name: options.name,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  try {
    const result = await consumeBucket(bucket, options.limit, options.windowSeconds);
    if (!result.allowed) return rateLimited(result.resetIn);
  } catch (error) {
    logError('rate-limit.db', error, { name: options.name });
    if (options.failClosed) {
      return Response.json(
        { error: 'Too many requests. Try again in a moment.', code: 'rate_limited' },
        { status: 429, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } },
      );
    }
  }
  return null;
}

/** Per-user daily AI budget. Returns a 429 once the route quota is exhausted. */
export async function enforceAiQuota(userId: string, route: string, limit: number) {
  try {
    const sql = getSql();
    const rows = await sql`
      insert into public.ai_usage (user_id, day, route, count)
      values (${userId}::uuid, current_date, ${route}, 1)
      on conflict (user_id, day, route) do update set count = public.ai_usage.count + 1
      returning count
    `;
    const count = Number((rows[0] as { count?: number } | undefined)?.count ?? 1);
    if (count > limit) {
      const tomorrow = new Date();
      tomorrow.setUTCHours(24, 0, 0, 0);
      const seconds = Math.max(60, Math.ceil((tomorrow.getTime() - Date.now()) / 1000));
      return rateLimited(seconds, 'You have reached today’s AI limit. Try again tomorrow.', 'ai_quota_exceeded');
    }
  } catch (error) {
    logError('ai.quota', error, { route });
    return Response.json(
      { error: 'AI is temporarily unavailable. Try again later.', code: 'ai_unavailable' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return null;
}

/** Best-effort quota refund when a charged AI call times out before producing a result. */
export async function refundAiQuota(userId: string, route: string) {
  try {
    const sql = getSql();
    await sql`
      update public.ai_usage
      set count = greatest(count - 1, 0)
      where user_id = ${userId}::uuid and day = current_date and route = ${route}
    `;
  } catch (error) {
    logError('ai.quota.refund', error, { route });
  }
}
