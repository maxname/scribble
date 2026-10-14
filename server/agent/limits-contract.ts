import { expect, it } from "vitest";
import type { AgentLimiter, AgentLimits } from "./limits.ts";

// What every limiter does (limits.test.ts runs it on the in-memory one,
// limits.db.test.ts on Redis): `make` builds one with these limits on a
// clock the test moves.
export function limiterContract(
  make: (limits: AgentLimits, now: () => number) => AgentLimiter | Promise<AgentLimiter>,
) {
  // 2026-10-14 23:00 UTC: an hour before the budget's day ends.
  const start = Date.UTC(2026, 9, 14, 23, 0, 0);
  const limits = { perMinute: 3, maxConcurrent: 2, dailyTokens: 1000 };
  const clock = () => {
    let now = start;
    return { now: () => now, wait: (ms: number) => (now += ms) };
  };

  it("lets a user ask N times a minute, then says when to try again", async () => {
    const time = clock();
    const limiter = await make({ ...limits, maxConcurrent: 0 }, time.now);
    for (let i = 0; i < 3; i++) {
      const taken = await limiter.acquire("ann", "p");
      expect(taken.ok).toBe(true);
      if (taken.ok) await taken.release();
      time.wait(10_000);
    }
    expect(await limiter.acquire("ann", "p")).toEqual({
      ok: false,
      code: "agent_rate_limited",
      retryAfter: 30,
      limit: 3,
    });
    // Others are not held back.
    expect((await limiter.acquire("bob", "p")).ok).toBe(true);
    // A minute after the first request, one more.
    time.wait(30_000);
    expect((await limiter.acquire("ann", "p")).ok).toBe(true);
    expect((await limiter.acquire("ann", "p")).ok).toBe(false);
  });

  it("lets a user have N answers streaming at once", async () => {
    const time = clock();
    const limiter = await make({ ...limits, perMinute: 0 }, time.now);
    const first = await limiter.acquire("ann", "p");
    const second = await limiter.acquire("ann", "p");
    expect([first.ok, second.ok]).toEqual([true, true]);
    expect(await limiter.acquire("ann", "p")).toMatchObject({
      ok: false,
      code: "agent_busy",
      limit: 2,
    });
    expect((await limiter.acquire("bob", "p")).ok).toBe(true);
    if (first.ok) await first.release();
    const third = await limiter.acquire("ann", "p");
    expect(third.ok).toBe(true);
    // A refused request takes no slot of the rate either.
    expect((await limiter.acquire("ann", "p")).ok).toBe(false);
    // A stream never released (its server died) frees its slot when its
    // lease ends.
    time.wait(60 * 60 * 1000);
    expect((await limiter.acquire("ann", "p")).ok).toBe(true);
  });

  it("stops a project's requests for the day once its tokens are spent", async () => {
    const time = clock();
    const limiter = await make({ ...limits, perMinute: 0, maxConcurrent: 0 }, time.now);
    await limiter.spend("p", 600);
    expect((await limiter.acquire("ann", "p")).ok).toBe(true);
    await limiter.spend("p", 400);
    // Until the next day (UTC), for everyone in the project.
    expect(await limiter.acquire("bob", "p")).toEqual({
      ok: false,
      code: "agent_budget_exhausted",
      retryAfter: 3600,
      limit: 1000,
    });
    expect((await limiter.acquire("ann", "other")).ok).toBe(true);
    time.wait(60 * 60 * 1000);
    expect((await limiter.acquire("bob", "p")).ok).toBe(true);
  });

  it("has no limit where it is 0", async () => {
    const time = clock();
    const limiter = await make({ perMinute: 0, maxConcurrent: 0, dailyTokens: 0 }, time.now);
    await limiter.spend("p", 10_000_000);
    for (let i = 0; i < 20; i++) expect((await limiter.acquire("ann", "p")).ok).toBe(true);
  });
}
