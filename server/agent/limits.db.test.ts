import { randomBytes } from "node:crypto";
import { Redis } from "@hocuspocus/extension-redis";
import { afterAll, describe } from "vitest";
import { loadConfig } from "../config.ts";
import { type AgentLimiter, redisLimiter } from "./limits.ts";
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

afterAll(async () => {
  const keys = await replicas[0]?.pub.keys(`${prefix}*`);
  if (keys?.length) await replicas[0]?.pub.del(...keys);
  for (const replica of replicas) {
    replica.pub.disconnect();
    replica.sub.disconnect();
  }
});

describe("redisLimiter", () => {
  let run = 0;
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
