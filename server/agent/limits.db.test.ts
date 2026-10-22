import { randomBytes } from "node:crypto";
import { Redis } from "@hocuspocus/extension-redis";
import { afterAll, describe, expect, it } from "vitest";
import { loadConfig } from "../config.ts";
import { type AgentLimiter, type AgentLimits, type RedisScripts, redisLimiter } from "./limits.ts";
import { limiterContract } from "./limits-contract.ts";

// The Redis limiter's scripts on the docker compose Redis (as the server
// reaches it: through the Hocuspocus extension's client), under a key
// prefix of its own that is deleted afterwards. Two connections stand for
// two replicas sharing the limits: requests take turns between them.
const { redis } = loadConfig(process.env);
const connect = () =>
  new Redis({
    host: redis.host,
    port: redis.port,
    ...(redis.password ? { options: { password: redis.password } } : {}),
  });
const replicas = [connect(), connect()];
const prefix = `scribble-test-${randomBytes(4).toString("hex")}:{agent}:`;
let run = 0;

afterAll(async () => {
  const keys = await replicas[0]?.pub.keys(`${prefix}*`);
  if (keys?.length) await replicas[0]?.pub.del(...keys);
  for (const replica of replicas) {
    replica.pub.disconnect();
    replica.sub.disconnect();
  }
});

describe("redisLimiter", () => {
  limiterContract((limits, now) => {
    const options = { now, prefix: `${prefix}${run++}:` };
    const limiters = replicas.map((replica) => redisLimiter(replica.pub, limits, options));
    let turn = 0;
    const limiter: AgentLimiter = {
      acquire: (...request) =>
        (limiters[turn++ % limiters.length] as AgentLimiter).acquire(...request),
    };
    return limiter;
  });
});

// ioredis keeps the commands that got no answer and sends them again when
// it reconnects, so a script may run twice for one call: what it did must
// not be done again. Here a script is sent again as it was (the same
// arguments), on either connection.
describe("redisLimiter, its scripts sent again", () => {
  type Sent = { args: Parameters<RedisScripts["eval"]>; reply: unknown };
  const first: RedisScripts = (replicas[0] as Redis).pub;
  const second: RedisScripts = (replicas[1] as Redis).pub;
  const all: AgentLimits = {
    perMinute: 0,
    maxConcurrent: 1,
    dailyTokensPerProject: 1000,
    dailyTokensPerUser: 1000,
    dailyTokensTotal: 1000,
  };
  const make = (limits: AgentLimits = all) => {
    let now = Date.UTC(2026, 9, 14, 23, 0, 0);
    const sent: Sent[] = [];
    const recorded: RedisScripts = {
      eval: async (...args) => {
        const reply = await first.eval(...args);
        sent.push({ args, reply });
        return reply;
      },
    };
    const limiter = redisLimiter(recorded, limits, {
      now: () => now,
      prefix: `${prefix}${run++}:`,
    });
    const last = () => sent.at(-1) as Sent;
    return { limiter, last, wait: (ms: number) => (now += ms) };
  };
  const taken = async (limiter: AgentLimiter, user: string, project: string, tokens: number) => {
    const slot = await limiter.acquire(user, project, tokens);
    if (!slot.ok) throw new Error(`refused: ${slot.code}`);
    return slot;
  };
  const totalGone = { ok: false, code: "agent_total_budget_exhausted" };

  it("gives back a settlement's rest once, sent again too, and answers as it did", async () => {
    const { limiter, last } = make();
    // 900 reserved, 100 spent: 800 come back; sent again, nothing more.
    await (await taken(limiter, "ann", "p", 900)).settle(100);
    const settlement = last();
    expect(await first.eval(...settlement.args)).toEqual(settlement.reply);
    expect(await second.eval(...settlement.args)).toEqual(settlement.reply);
    await taken(limiter, "ann", "p", 900);
    expect(await limiter.acquire("ann", "p", 1)).toMatchObject(totalGone);
  });

  it("charges a settlement after its slot's lease once, sent again too", async () => {
    const { limiter, last, wait } = make();
    const slow = await taken(limiter, "ann", "p", 900);
    wait(10 * 60 * 1000);
    await slow.settle(100);
    const settlement = last();
    await first.eval(...settlement.args);
    await second.eval(...settlement.args);
    await taken(limiter, "ann", "p", 900);
    expect(await limiter.acquire("ann", "p", 1)).toMatchObject(totalGone);
  });

  it("reserves once, a reservation sent again too", async () => {
    const { limiter, last } = make({ ...all, perMinute: 2, maxConcurrent: 2 });
    const slot = await taken(limiter, "ann", "p", 400);
    const reservation = last();
    expect(await second.eval(...reservation.args)).toEqual(reservation.reply);
    // Neither more tokens, nor another request in the minute, nor another
    // stream.
    const next = await taken(limiter, "ann", "p", 600);
    expect(await limiter.acquire("ann", "p", 0)).toMatchObject(totalGone);
    await slot.settle(400);
    await next.settle(0);
    await taken(limiter, "bob", "p", 600);
  });
});
