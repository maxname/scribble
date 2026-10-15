// What the agent may cost: every member asks it (viewers too), so requests
// are bounded per user — so many a minute, so many answers streaming at once
// — and its tokens a day (UTC) per project, per user (over all their
// projects, so a new project brings no new budget) and in total (the whole
// deployment: its vendor key). The limiter is shared by the server's
// replicas through Redis; the in-memory one is for tests and a single
// process. 0 in a limit: no limit.
//
// The budgets are in tokens (input + output, as the vendor counts them), not
// money: what a token costs depends on the model and the vendor, so the bill
// itself is bounded by a spending limit set at the vendor. A request reserves
// the most it may use (`agent/cost.ts`: an upper bound on its input plus the
// answer's cap) of all three budgets at once, before the vendor is asked, so
// requests at once never share the same rest of a day; when it ends, it is
// settled at what the vendor reported, or — when that is unknown (cut short,
// failed) — at its reservation (routes/agent.ts). A request whose server died
// never settles: its reservation stays counted; only its slot is freed, when
// its lease ends. So what the requests of a day are charged never passes a
// budget as long as what the vendor bills stays within the reservation —
// which `agent/cost.ts` bounds — and Redis keeps its counts.

export interface AgentLimits {
  // Requests per user in any 60 seconds.
  perMinute: number;
  // Answers streaming at once per user.
  maxConcurrent: number;
  // Input + output tokens a day: per project, per user, for everyone.
  dailyTokensPerProject: number;
  dailyTokensPerUser: number;
  dailyTokensTotal: number;
}

export const DEFAULT_AGENT_LIMITS: AgentLimits = {
  perMinute: 10,
  maxConcurrent: 2,
  dailyTokensPerProject: 2_000_000,
  dailyTokensPerUser: 2_000_000,
  dailyTokensTotal: 20_000_000,
};

export type LimitCode =
  | "agent_rate_limited"
  | "agent_busy"
  | "agent_budget_exhausted"
  | "agent_user_budget_exhausted"
  | "agent_total_budget_exhausted"
  | "agent_request_too_large";

// Why not now: the limit hit and in how many seconds to try again (a request
// larger than a whole day's budget, agent_request_too_large, never fits: 0).
export interface Refusal {
  ok: false;
  code: LimitCode;
  retryAfter: number;
  limit: number;
}

// A request's place within the limits, its tokens reserved.
export interface Slot {
  ok: true;
  // The request is over and is charged `tokens` (input + output): they
  // replace its reservation on the day it was made, in each budget (the rest
  // is given back; more is charged as it is) and the slot is freed. Only the
  // first call counts.
  settle(tokens: number): Promise<void>;
}

export type Acquired = Slot | Refusal;

export interface AgentLimiter {
  // Takes a slot for a request by `userId` on `projectId` and reserves
  // `tokens` of the day's budgets for it (the project's, the user's, the
  // total), or says why not. The slot is held until `settle` (or until its
  // lease ends, if the process holding it died).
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

// The day's budgets a request draws on, in the order they are checked (the
// widest first: when several are spent, the user hears about the one that
// holds everyone back).
interface Budget {
  code: LimitCode;
  limit: number;
  key: string;
}
const budgetsOf = (
  limits: AgentLimits,
  userId: string,
  projectId: string,
  day: string,
): Budget[] => [
  { code: "agent_total_budget_exhausted", limit: limits.dailyTokensTotal, key: `total:${day}` },
  {
    code: "agent_user_budget_exhausted",
    limit: limits.dailyTokensPerUser,
    key: `user:${userId}:${day}`,
  },
  {
    code: "agent_budget_exhausted",
    limit: limits.dailyTokensPerProject,
    key: `project:${projectId}:${day}`,
  },
];

export function memoryLimiter(
  limits: AgentLimits,
  { now = Date.now, leaseMs = DEFAULT_LEASE_MS }: LimiterOptions = {},
): AgentLimiter {
  // Each user's requests (when) and streams (until when), each budget's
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
      const budgets = budgetsOf(limits, userId, projectId, today);
      const tooLarge = budgets.find(({ limit }) => limit > 0 && reserve > limit);
      if (tooLarge) {
        return { ok: false, code: "agent_request_too_large", retryAfter: 0, limit: tooLarge.limit };
      }
      for (const { code, limit, key } of budgets) {
        const used = counted.get(key) ?? 0;
        if (limit > 0 && (used >= limit || used + reserve > limit)) {
          return { ok: false, code, retryAfter: seconds(untilTomorrow(time)), limit };
        }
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
      for (const { key } of budgets) counted.set(key, (counted.get(key) ?? 0) + reserve);
      let settled = false;
      return {
        ok: true,
        settle: async (spent) => {
          if (settled) return;
          settled = true;
          open.delete(slot);
          for (const { key } of budgets) {
            // Its day may be over and forgotten.
            const before = counted.get(key);
            if (before !== undefined)
              counted.set(key, Math.max(0, before - reserve + whole(spent)));
          }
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

// One script checks every limit, takes the slot and reserves the tokens of
// all three budgets, so replicas never both take the last of any. KEYS: the
// user's requests (sorted set: request id by time), the user's streams
// (request id by lease end), today's tokens (spent and reserved) of the
// whole deployment, of the user and of the project — in the order they are
// checked. ARGV: now, request id, per minute, at once, lease (ms), ms until
// tomorrow, tokens to reserve, then the three budgets' limits in the KEYS'
// order and their codes. Answers {code, retry after ms, limit}.
const ACQUIRE = `
local now = tonumber(ARGV[1])
local perMinute = tonumber(ARGV[3])
local maxConcurrent = tonumber(ARGV[4])
local lease = tonumber(ARGV[5])
local reserve = tonumber(ARGV[7])
for i = 1, 3 do
  local limit = tonumber(ARGV[7 + i])
  if limit > 0 and reserve > limit then
    return {'agent_request_too_large', 0, limit}
  end
end
for i = 1, 3 do
  local limit = tonumber(ARGV[7 + i])
  local used = tonumber(redis.call('GET', KEYS[2 + i]) or '0')
  if limit > 0 and (used >= limit or used + reserve > limit) then
    return {ARGV[10 + i], tonumber(ARGV[6]), limit}
  end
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
for i = 3, 5 do
  redis.call('INCRBY', KEYS[i], reserve)
  redis.call('PEXPIRE', KEYS[i], ${TOKENS_TTL_MS})
end
return {'ok', 0, 0}
`;

// Frees the slot and replaces the reservation by what was charged, in each
// budget, on the day it was made (a day already gone from Redis is left
// alone). KEYS: the user's streams, then the three budgets' tokens that day.
// ARGV: request id, charged − reserved.
const SETTLE = `
redis.call('ZREM', KEYS[1], ARGV[1])
local change = tonumber(ARGV[2])
if change ~= 0 then
  for i = 2, 4 do
    if redis.call('EXISTS', KEYS[i]) == 1 then
      if redis.call('INCRBY', KEYS[i], change) < 0 then
        redis.call('SET', KEYS[i], 0, 'PX', ${TOKENS_TTL_MS})
      end
    end
  end
end
return 1
`;

// `prefix` keeps every key in one hash slot ({agent}), as a Lua script's keys
// must be in a Redis Cluster. The project's tokens keep the key they had
// before the user's and the total budgets came (`tokens:<project>:<day>`).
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
      const day = dayOf(time);
      const streamsKey = `${prefix}streams:${userId}`;
      const budgets = budgetsOf(limits, userId, projectId, day);
      const tokenKeys = [
        `${prefix}total-tokens:${day}`,
        `${prefix}user-tokens:${userId}:${day}`,
        `${prefix}tokens:${projectId}:${day}`,
      ];
      const [code, retryMs, limit] = (await redis.eval(
        ACQUIRE,
        5,
        `${prefix}requests:${userId}`,
        streamsKey,
        ...tokenKeys,
        time,
        id,
        limits.perMinute,
        limits.maxConcurrent,
        leaseMs,
        untilTomorrow(time),
        reserve,
        ...budgets.map((budget) => budget.limit),
        ...budgets.map((budget) => budget.code),
      )) as [string, number, number];
      if (code === "agent_request_too_large") {
        return { ok: false, code, retryAfter: 0, limit };
      }
      if (code !== "ok") {
        return { ok: false, code: code as LimitCode, retryAfter: seconds(retryMs), limit };
      }
      let settled = false;
      return {
        ok: true,
        settle: async (spent) => {
          if (settled) return;
          settled = true;
          await redis.eval(SETTLE, 4, streamsKey, ...tokenKeys, id, whole(spent) - reserve);
        },
      };
    },
  };
}
