import { describe } from "vitest";
import { memoryLimiter } from "./limits.ts";
import { limiterContract } from "./limits-contract.ts";

describe("memoryLimiter", () => {
  limiterContract((limits, now) => memoryLimiter(limits, { now }));
});
