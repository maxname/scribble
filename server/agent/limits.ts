// What the agent may cost: every member asks it (viewers too), so requests
// are bounded per user — so many a minute, so many answers streaming at once
// — and the tokens per project and day (UTC). The limiter is shared by the
// server's replicas through Redis; the in-memory one is for tests and a
// single process. 0 in a limit: no limit.
//
// The day's budget is in tokens (input + output, as the vendor counts them),
// not money: what a token costs depends on the model and the vendor, so the
// bill itself is bounded by a spending limit set at the vendor. It is a hard
// budget: a request reserves what it may use at most (its input, estimated,
// and the answer's cap) before the vendor is asked, so requests at once
// never share the same rest of the day; when it ends, what it used replaces
// the reservation. A request whose server died never settles: its
// reservation stays counted (what the vendor billed for it is unknown, the
// reservation is its most); only its slot is freed, when its lease ends.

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

// A request's place within the limits, its tokens reserved.
export interface Slot {
  ok: true;
  // The request is over, having used `tokens` (input + output): they replace
  // its reservation on the day it was made (the rest is given back, or more
  // is charged) and the slot is freed. Only the first call counts.
  settle(tokens: number): Promise<void>;
}

export type Acquired = Slot | Refusal;

export interface AgentLimiter {
  // Takes a slot for a request by `userId` on `projectId` and reserves
  // `tokens` of the project's day for it, or says why not (a reservation the
  // rest of the day cannot hold: agent_budget_exhausted). The slot is held
  // until `settle` (or until its lease ends, if the process holding it died).
  acquire(userId: string, projectId: string, tokens: number): Promise<Acquired>;
}

export interface LimiterOptions {
  now?: () => number;
  // How long a slot is held at most (longer than the longest answer).
  leaseMs?: number;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
// A day's tokens are kept a day longer than their day (clocks of replicas
// differ; an answer started before midnight settles after it).
const TOKENS_TTL_MS = 2 * DAY;
// The longest answer is cut at 5 minutes (routes/agent.ts); a slot is
// given back a minute after that at the latest.
export const DEFAULT_LEASE_MS = 6 * MINUTE;
// A busy user is told to try again in a few seconds (an answer ends soon,
// or they stop it).
const BUSY_RETRY_S = 5;

const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);
const untilTomorrow = (now: number) => DAY - (now % DAY);
const seconds = (ms: number) => Math.max(1, Math.ceil(ms / 1000));
// Tokens as a whole number ≥ 0.
const whole = (tokens: number) => (Number.isFinite(tokens) && tokens > 0 ? Math.ceil(tokens) : 0);

export function memoryLimiter(
  limits: AgentLimits,
  { now = Date.now, leaseMs = DEFAULT_LEASE_MS }: LimiterOptions = {},
): AgentLimiter {
  // Each user's requests (when) and streams (until when), each project's
  // tokens by day (spent and reserved).
  const requests = new Map<string, number[]>();
  const streams = new Map<string, Map<symbol, number>>();
  const counted = new Map<string, number>();
  return {
    async acquire(userId, projectId, tokens) {
      const time = now();
      const reserve = whole(tokens);
      const today = dayOf(time);
      for (const key of counted.keys()) if (!key.endsWith(today)) counted.delete(key);
      const key = `${projectId}:${today}`;
      const used = counted.get(key) ?? 0;
      const daily = limits.dailyTokens;
      if (daily > 0 && (used >= daily || used + reserve > daily)) {
        return {
          ok: false,
          code: "agent_budget_exhausted",
          retryAfter: seconds(untilTomorrow(time)),
          limit: daily,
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
      counted.set(key, used + reserve);
      let settled = false;
      return {
        ok: true,
        settle: async (spent) => {
          if (settled) return;
          settled = true;
          open.delete(slot);
          // Its day may be over and forgotten.
          const before = counted.get(key);
          if (before !== undefined) counted.set(key, Math.max(0, before - reserve + whole(spent)));
        },
      };
    },
  };
}

// The part of an ioredis client used here (the Hocuspocus Redis extension's
// `pub` client in server/index.ts).
export interface RedisScripts {
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
}

// One script checks all three limits, takes the slot and reserves the
// tokens, so replicas never both take the last one. KEYS: the user's
// requests (sorted set: request id by time), the user's streams (request id
// by lease end), the project's tokens today (spent and reserved). ARGV: now,
// request id, per minute, at once, tokens a day, lease (ms), ms until
// tomorrow, tokens to reserve. Answers {code, retry after ms, limit}.
const ACQUIRE = `
local now = tonumber(ARGV[1])
local perMinute = tonumber(ARGV[3])
local maxConcurrent = tonumber(ARGV[4])
local dailyTokens = tonumber(ARGV[5])
local lease = tonumber(ARGV[6])
local reserve = tonumber(ARGV[8])
local used = tonumber(redis.call('GET', KEYS[3]) or '0')
if dailyTokens > 0 and (used >= dailyTokens or used + reserve > dailyTokens) then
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
redis.call('INCRBY', KEYS[3], reserve)
redis.call('PEXPIRE', KEYS[3], ${TOKENS_TTL_MS})
return {'ok', 0, 0}
`;

// Frees the slot and replaces the reservation by what was used, on the day
// it was made (a day already gone from Redis is left alone). KEYS: the
// user's streams, the project's tokens that day. ARGV: request id, used −
// reserved.
const SETTLE = `
redis.call('ZREM', KEYS[1], ARGV[1])
local change = tonumber(ARGV[2])
if change ~= 0 and redis.call('EXISTS', KEYS[2]) == 1 then
  if redis.call('INCRBY', KEYS[2], change) < 0 then
    redis.call('SET', KEYS[2], 0, 'PX', ${TOKENS_TTL_MS})
  end
end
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
  return {
    async acquire(userId, projectId, tokens) {
      const time = now();
      const reserve = whole(tokens);
      const id = crypto.randomUUID();
      const streamsKey = `${prefix}streams:${userId}`;
      const tokensKey = `${prefix}tokens:${projectId}:${dayOf(time)}`;
      const [code, retryMs, limit] = (await redis.eval(
        ACQUIRE,
        3,
        `${prefix}requests:${userId}`,
        streamsKey,
        tokensKey,
        time,
        id,
        limits.perMinute,
        limits.maxConcurrent,
        limits.dailyTokens,
        leaseMs,
        untilTomorrow(time),
        reserve,
      )) as [string, number, number];
      if (code !== "ok") {
        return { ok: false, code: code as LimitCode, retryAfter: seconds(retryMs), limit };
      }
      let settled = false;
      return {
        ok: true,
        settle: async (spent) => {
          if (settled) return;
          settled = true;
          await redis.eval(SETTLE, 2, streamsKey, tokensKey, id, whole(spent) - reserve);
        },
      };
    },
  };
}
