import { logWarn } from '@/server/log';
import { getRedis, redisKey } from '@/lib/redis';

/**
 * Shared AI spend and availability controls.
 *
 * All state lives in Upstash Redis when configured so every server instance
 * enforces the same global budget, per-model budget, concurrency cap and
 * circuit breaker. If Redis is configured but unavailable, controls fail
 * closed (no paid upstream call). Without Redis (local dev/tests) an
 * equivalent in-memory guard keeps the tests deterministic.
 */

type ControlResult =
  | { ok: true; lease: AiLease }
  | { ok: false; reason: 'budget' | 'model_budget' | 'concurrency' | 'circuit_open' | 'unavailable' };

export type AiLease = {
  model: string;
  success: () => Promise<void>;
  failure: () => Promise<void>;
  release: () => Promise<void>;
};

function intEnv(name: string, fallback: number, min = 1, max = 1_000_000) {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) ? Math.min(Math.max(Math.floor(parsed), min), max) : fallback;
}

export function aiControlsConfig() {
  return {
    globalDailyLimit: intEnv('AI_GLOBAL_DAILY_LIMIT', 500),
    modelDailyLimit: intEnv('AI_MODEL_DAILY_LIMIT', 300),
    maxConcurrency: intEnv('AI_MAX_CONCURRENT', 4, 1, 64),
    circuitFailureThreshold: intEnv('AI_CIRCUIT_FAILURE_THRESHOLD', 5, 1, 1000),
    circuitCooldownSeconds: intEnv('AI_CIRCUIT_COOLDOWN_SECONDS', 60, 1, 3600),
  };
}

function dayKey() {
  return new Date().toISOString().slice(0, 10);
}

function secondsUntilDayEnd() {
  const now = new Date();
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 1));
  return Math.max(60, Math.ceil((end.getTime() - now.getTime()) / 1000));
}

// In-memory fallback (only used when Redis is not configured).
const memory = {
  day: dayKey(),
  global: 0,
  models: new Map<string, number>(),
  active: 0,
  failures: 0,
  openUntil: 0,
};

function resetMemoryIfNewDay() {
  const today = dayKey();
  if (memory.day !== today) {
    memory.day = today;
    memory.global = 0;
    memory.models.clear();
  }
}

export function resetAiControlsForTests() {
  memory.day = dayKey();
  memory.global = 0;
  memory.models.clear();
  memory.active = 0;
  memory.failures = 0;
  memory.openUntil = 0;
}

const ACQUIRE_SCRIPT = `
local active = redis.call('INCR', KEYS[1])
if active == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
if active > tonumber(ARGV[2]) then
  redis.call('DECR', KEYS[1])
  return 0
end
return 1
`;

const BUDGET_SCRIPT = `
local globalCount = redis.call('INCR', KEYS[1])
if globalCount == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
if globalCount > tonumber(ARGV[2]) then
  redis.call('DECR', KEYS[1])
  return 0
end
local modelCount = redis.call('INCR', KEYS[2])
if modelCount == 1 then redis.call('EXPIRE', KEYS[2], ARGV[1]) end
if modelCount > tonumber(ARGV[3]) then
  redis.call('DECR', KEYS[2])
  redis.call('DECR', KEYS[1])
  return 0
end
return 1
`;

const RELEASE_SCRIPT = `
local active = tonumber(redis.call('GET', KEYS[1]) or '0')
if active > 0 then redis.call('DECR', KEYS[1]) end
return 1
`;

async function releaseRedisSlot(redis: NonNullable<ReturnType<typeof getRedis>>, key: string) {
  try {
    await redis.eval(RELEASE_SCRIPT, [key], ['120']);
  } catch {
    // The slot key expires on its own; releasing is best effort.
  }
}

async function acquireRedisLease(model: string, config: ReturnType<typeof aiControlsConfig>): Promise<ControlResult> {
  const redis = getRedis();
  if (!redis) return { ok: false, reason: 'unavailable' };
  try {
    const open = await redis.get<string>(redisKey('ai:circuit:open'));
    if (open) return { ok: false, reason: 'circuit_open' };

    const concurrencyKey = redisKey('ai:concurrency:active');
    const acquired = await redis.eval(
      ACQUIRE_SCRIPT,
      [concurrencyKey],
      ['180', String(config.maxConcurrency)]
    );
    if (Number(acquired) !== 1) return { ok: false, reason: 'concurrency' };

    const date = dayKey();
    const budget = await redis.eval(
      BUDGET_SCRIPT,
      [redisKey(`ai:budget:global:${date}`), redisKey(`ai:budget:model:${model}:${date}`)],
      [String(secondsUntilDayEnd()), String(config.globalDailyLimit), String(config.modelDailyLimit)]
    );
    if (Number(budget) !== 1) {
      await releaseRedisSlot(redis, concurrencyKey);
      return { ok: false, reason: 'budget' };
    }

    let released = false;
    const release = async () => {
      if (released) return;
      released = true;
      await releaseRedisSlot(redis, concurrencyKey);
    };
    return {
      ok: true,
      lease: {
        model,
        async success() {
          try {
            await redis.del(redisKey('ai:circuit:failures'), redisKey('ai:circuit:open'));
          } catch {
            // Best effort reset.
          }
        },
        async failure() {
          try {
            const failures = await redis.incr(redisKey('ai:circuit:failures'));
            await redis.expire(redisKey('ai:circuit:failures'), config.circuitCooldownSeconds * 2);
            if (Number(failures) >= config.circuitFailureThreshold) {
              await redis.set(redisKey('ai:circuit:open'), '1', {
                ex: config.circuitCooldownSeconds,
              });
            }
          } catch {
            // Best effort breaker update.
          }
        },
        release,
      },
    };
  } catch (error) {
    logWarn('ai.controls.unavailable', {
      message: error instanceof Error ? error.message : String(error),
    });
    return { ok: false, reason: 'unavailable' };
  }
}

function acquireMemoryLease(model: string, config: ReturnType<typeof aiControlsConfig>): ControlResult {
  resetMemoryIfNewDay();
  if (memory.openUntil > Date.now()) return { ok: false, reason: 'circuit_open' };
  if (memory.active >= config.maxConcurrency) return { ok: false, reason: 'concurrency' };
  if (memory.global >= config.globalDailyLimit) return { ok: false, reason: 'budget' };
  if ((memory.models.get(model) ?? 0) >= config.modelDailyLimit) {
    return { ok: false, reason: 'model_budget' };
  }
  memory.active += 1;
  memory.global += 1;
  memory.models.set(model, (memory.models.get(model) ?? 0) + 1);
  let released = false;
  return {
    ok: true,
    lease: {
      model,
      async success() {
        memory.failures = 0;
        memory.openUntil = 0;
      },
      async failure() {
        memory.failures += 1;
        if (memory.failures >= config.circuitFailureThreshold) {
          memory.openUntil = Date.now() + config.circuitCooldownSeconds * 1000;
        }
      },
      async release() {
        if (released) return;
        released = true;
        memory.active = Math.max(0, memory.active - 1);
      },
    },
  };
}

/** Reserves one AI call: checks breaker, concurrency and daily budgets. */
export async function acquireAiCall(model: string): Promise<ControlResult> {
  const config = aiControlsConfig();
  if (getRedis()) return acquireRedisLease(model, config);
  return acquireMemoryLease(model, config);
}

export function aiControlMessage(reason: Extract<ControlResult, { ok: false }>['reason']) {
  if (reason === 'budget' || reason === 'model_budget') {
    return { status: 429, code: 'ai_budget_exceeded', error: 'AI is busy today. Try again tomorrow.' };
  }
  if (reason === 'concurrency' || reason === 'circuit_open' || reason === 'unavailable') {
    return {
      status: 503,
      code: 'ai_unavailable',
      error: 'AI is temporarily unavailable. Try again in a moment.',
    };
  }
  return { status: 503, code: 'ai_unavailable', error: 'AI is temporarily unavailable.' };
}

/** Serializes control checks/updates for tests and diagnostics. */
export function aiControlSnapshot() {
  resetMemoryIfNewDay();
  return {
    day: memory.day,
    global: memory.global,
    models: Object.fromEntries(memory.models),
    active: memory.active,
    failures: memory.failures,
    openUntil: memory.openUntil,
  };
}
