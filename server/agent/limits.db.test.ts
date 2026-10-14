import { randomBytes } from "node:crypto";
import { Redis } from "@hocuspocus/extension-redis";
import { afterAll, describe } from "vitest";
import { loadConfig } from "../config.ts";
import { redisLimiter } from "./limits.ts";
import { limiterContract } from "./limits-contract.ts";

// The Redis limiter's scripts on the docker compose Redis (as the server
// reaches it: through the Hocuspocus extension's client), under a key
// prefix of its own that is deleted afterwards.
const { redis } = loadConfig(process.env);
const extension = new Redis({
  host: redis.host,
  port: redis.port,
  ...(redis.password ? { options: { password: redis.password } } : {}),
});
const prefix = `scribble-test-${randomBytes(4).toString("hex")}:{agent}:`;

afterAll(async () => {
  const keys = await extension.pub.keys(`${prefix}*`);
  if (keys.length > 0) await extension.pub.del(...keys);
  extension.pub.disconnect();
  extension.sub.disconnect();
});

describe("redisLimiter", () => {
  let run = 0;
  limiterContract((limits, now) =>
    redisLimiter(extension.pub, limits, { now, prefix: `${prefix}${run++}:` }),
  );
});
