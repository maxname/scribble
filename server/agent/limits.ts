// What the agent may cost: every member asks it (viewers too), so requests
// are bounded per user — so many a minute, so many answers streaming at once
// — and the tokens per project and day (UTC). The limiter is shared by the
// server's replicas through Redis; the in-memory one is for tests and a
// single process. 0 in a limit: no limit.

export interface AgentLimits {
  // Requests per user in any 60 seconds.
  perMinute: number;
  // Answers streaming at once per user.
  maxConcurrent: number;
  // Input + output tokens per project and day.
  dailyTokens: number;
}

export const DEFAULT_AGENT_LIMITS: AgentLimits = {
  perMinute: 10,
  maxConcurrent: 2,
  dailyTokens: 2_000_000,
};

export type LimitCode = "agent_rate_limited" | "agent_busy" | "agent_budget_exhausted";

// Why not now: the limit hit and in how many seconds to try again.
export interface Refusal {
  ok: false;
  code: LimitCode;
  retryAfter: number;
  limit: number;
}

export type Acquired = { ok: true; release(): Promise<void> } | Refusal;

export interface AgentLimiter {
  // Takes a slot for a request by `userId` on `projectId`, or says why not.
  // The slot is held until `release` (or its lease ends, if the process
  // holding it died).
  acquire(userId: string, projectId: string): Promise<Acquired>;
  // Counts the tokens a request used against the project's day.
  spend(projectId: string, tokens: number): Promise<void>;
}

export interface LimiterOptions {
  now?: () => number;
  // How long a slot is held at most (longer than the longest answer).
  leaseMs?: number;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
// The longest answer is cut at 5 minutes (routes/agent.ts); a slot is
// given back a minute after that at the latest.
export const DEFAULT_LEASE_MS = 6 * MINUTE;
// A busy user is told to try again in a few seconds (an answer ends soon,
// or they stop it).
const BUSY_RETRY_S = 5;

const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);
const untilTomorrow = (now: number) => DAY - (now % DAY);
const seconds = (ms: number) => Math.max(1, Math.ceil(ms / 1000));

export function memoryLimiter(
  limits: AgentLimits,
  { now = Date.now, leaseMs = DEFAULT_LEASE_MS }: LimiterOptions = {},
): AgentLimiter {
  // Each user's requests (when) and streams (until when), each project's
  // tokens by day.
  const requests = new Map<string, number[]>();
  const streams = new Map<string, Map<symbol, number>>();
  const spent = new Map<string, number>();
  return {
    async acquire(userId, projectId) {
      const time = now();
      const used = spent.get(`${projectId}:${dayOf(time)}`) ?? 0;
      if (limits.dailyTokens > 0 && used >= limits.dailyTokens) {
        return {
          ok: false,
          code: "agent_budget_exhausted",
          retryAfter: seconds(untilTomorrow(time)),
          limit: limits.dailyTokens,
        };
      }
      const recent = (requests.get(userId) ?? []).filter((at) => at > time - MINUTE);
      requests.set(userId, recent);
      if (limits.perMinute > 0 && recent.length >= limits.perMinute) {
        return {
          ok: false,
          code: "agent_rate_limited",
          retryAfter: seconds((recent[0] as number) + MINUTE - time),
          limit: limits.perMinute,
        };
      }
      const open = streams.get(userId) ?? new Map<symbol, number>();
      for (const [slot, until] of open) if (until <= time) open.delete(slot);
      streams.set(userId, open);
      if (limits.maxConcurrent > 0 && open.size >= limits.maxConcurrent) {
        return {
          ok: false,
          code: "agent_busy",
          retryAfter: BUSY_RETRY_S,
          limit: limits.maxConcurrent,
        };
      }
      recent.push(time);
      const slot = Symbol();
      open.set(slot, time + leaseMs);
      return {
        ok: true,
        release: async () => {
          open.delete(slot);
        },
      };
    },
    async spend(projectId, tokens) {
      const today = dayOf(now());
      for (const key of spent.keys()) if (!key.endsWith(today)) spent.delete(key);
      const key = `${projectId}:${today}`;
      spent.set(key, (spent.get(key) ?? 0) + tokens);
    },
  };
}

// The part of an ioredis client used here (the Hocuspocus Redis extension's
// `pub` client in server/index.ts).
export interface RedisScripts {
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
}

// One script checks all three limits and takes the slot, so replicas never
// both take the last one. KEYS: the user's requests (sorted set: request id
// by time), the user's streams (request id by lease end), the project's
// tokens today. ARGV: now, request id, per minute, at once, tokens a day,
// lease (ms), ms until tomorrow. Answers {code, retry after ms, limit}.
const ACQUIRE = `
local now = tonumber(ARGV[1])
local perMinute = tonumber(ARGV[3])
local maxConcurrent = tonumber(ARGV[4])
local dailyTokens = tonumber(ARGV[5])
local lease = tonumber(ARGV[6])
if dailyTokens > 0 and tonumber(redis.call('GET', KEYS[3]) or '0') >= dailyTokens then
  return {'agent_budget_exhausted', tonumber(ARGV[7]), dailyTokens}
end
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - ${MINUTE})
if perMinute > 0 and redis.call('ZCARD', KEYS[1]) >= perMinute then
  local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  return {'agent_rate_limited', tonumber(oldest[2]) + ${MINUTE} - now, perMinute}
end
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now)
if maxConcurrent > 0 and redis.call('ZCARD', KEYS[2]) >= maxConcurrent then
  return {'agent_busy', ${BUSY_RETRY_S * 1000}, maxConcurrent}
end
redis.call('ZADD', KEYS[1], now, ARGV[2])
redis.call('PEXPIRE', KEYS[1], ${MINUTE})
redis.call('ZADD', KEYS[2], now + lease, ARGV[2])
redis.call('PEXPIRE', KEYS[2], lease)
return {'ok', 0, 0}
`;

const RELEASE = "return redis.call('ZREM', KEYS[1], ARGV[1])";

// Tokens are kept a day longer than their day (clocks of replicas differ).
const SPEND = `
redis.call('INCRBY', KEYS[1], ARGV[1])
redis.call('PEXPIRE', KEYS[1], ${2 * DAY})
return 1
`;

// `prefix` keeps every key in one hash slot ({agent}), as a Lua script's keys
// must be in a Redis Cluster.
export function redisLimiter(
  redis: RedisScripts,
  limits: AgentLimits,
  {
    now = Date.now,
    leaseMs = DEFAULT_LEASE_MS,
    prefix = "scribble:{agent}:",
  }: LimiterOptions & { prefix?: string } = {},
): AgentLimiter {
  const tokensKey = (projectId: string, time: number) =>
    `${prefix}tokens:${projectId}:${dayOf(time)}`;
  return {
    async acquire(userId, projectId) {
      const time = now();
      const id = crypto.randomUUID();
      const streamsKey = `${prefix}streams:${userId}`;
      const [code, retryMs, limit] = (await redis.eval(
        ACQUIRE,
        3,
        `${prefix}requests:${userId}`,
        streamsKey,
        tokensKey(projectId, time),
        time,
        id,
        limits.perMinute,
        limits.maxConcurrent,
        limits.dailyTokens,
        leaseMs,
        untilTomorrow(time),
      )) as [string, number, number];
      if (code === "ok") {
        return {
          ok: true,
          release: async () => {
            await redis.eval(RELEASE, 1, streamsKey, id);
          },
        };
      }
      return { ok: false, code: code as LimitCode, retryAfter: seconds(retryMs), limit };
    },
    async spend(projectId, tokens) {
      if (tokens <= 0) return;
      await redis.eval(SPEND, 1, tokensKey(projectId, now()), Math.round(tokens));
    },
  };
}
