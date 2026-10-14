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
  const budgetGone = { ok: false, code: "agent_budget_exhausted", limit: 1000 };

  it("lets a user ask N times a minute, then says when to try again", async () => {
    const time = clock();
    const limiter = await make({ ...limits, maxConcurrent: 0 }, time.now);
    for (let i = 0; i < 3; i++) {
      const taken = await limiter.acquire("ann", "p", 10);
      expect(taken.ok).toBe(true);
      if (taken.ok) await taken.settle(10);
      time.wait(10_000);
    }
    expect(await limiter.acquire("ann", "p", 10)).toEqual({
      ok: false,
      code: "agent_rate_limited",
      retryAfter: 30,
      limit: 3,
    });
    // Others are not held back.
    expect((await limiter.acquire("bob", "p", 10)).ok).toBe(true);
    // A minute after the first request, one more.
    time.wait(30_000);
    expect((await limiter.acquire("ann", "p", 10)).ok).toBe(true);
    expect((await limiter.acquire("ann", "p", 10)).ok).toBe(false);
  });

  it("lets a user have N answers streaming at once", async () => {
    const time = clock();
    const limiter = await make({ ...limits, perMinute: 0 }, time.now);
    const first = await limiter.acquire("ann", "p", 10);
    const second = await limiter.acquire("ann", "p", 10);
    expect([first.ok, second.ok]).toEqual([true, true]);
    expect(await limiter.acquire("ann", "p", 10)).toMatchObject({
      ok: false,
      code: "agent_busy",
      limit: 2,
    });
    expect((await limiter.acquire("bob", "p", 10)).ok).toBe(true);
    if (first.ok) await first.settle(10);
    const third = await limiter.acquire("ann", "p", 10);
    expect(third.ok).toBe(true);
    // A refused request takes no slot of the rate either.
    expect((await limiter.acquire("ann", "p", 10)).ok).toBe(false);
    // A stream never settled (its server died) frees its slot when its
    // lease ends.
    time.wait(10 * 60 * 1000);
    expect((await limiter.acquire("ann", "p", 10)).ok).toBe(true);
  });

  it("reserves a request's tokens up front, so requests at once never share the rest", async () => {
    const time = clock();
    const limiter = await make({ ...limits, perMinute: 0, maxConcurrent: 0 }, time.now);
    const first = await limiter.acquire("ann", "p", 600);
    expect(first.ok).toBe(true);
    // Nothing spent yet, but 600 are held: 600 more do not fit, for anyone.
    expect(await limiter.acquire("bob", "p", 600)).toEqual({ ...budgetGone, retryAfter: 3600 });
    const second = await limiter.acquire("bob", "p", 400);
    expect(second.ok).toBe(true);
    expect(await limiter.acquire("carl", "p", 1)).toMatchObject(budgetGone);
    // Other projects have their own day.
    expect((await limiter.acquire("ann", "other", 1000)).ok).toBe(true);
  });

  it("settles a request at what it used: the rest given back, or more charged", async () => {
    const time = clock();
    const limiter = await make({ ...limits, perMinute: 0, maxConcurrent: 0 }, time.now);
    const first = await limiter.acquire("ann", "p", 600);
    if (!first.ok) throw new Error("refused");
    await first.settle(100);
    // Settled once: a second call changes nothing.
    await first.settle(0);
    const second = await limiter.acquire("bob", "p", 900);
    expect(second.ok).toBe(true);
    expect(await limiter.acquire("bob", "p", 1)).toMatchObject(budgetGone);
    if (!second.ok) throw new Error("refused");
    // Used more than it reserved (the input was underestimated): 100 + 950.
    await second.settle(950);
    expect(await limiter.acquire("carl", "p", 0)).toMatchObject(budgetGone);
  });

  it("stops a project's requests for the day once its tokens are spent", async () => {
    const time = clock();
    const limiter = await make({ ...limits, perMinute: 0, maxConcurrent: 0 }, time.now);
    const first = await limiter.acquire("ann", "p", 1000);
    if (!first.ok) throw new Error("refused");
    await first.settle(1000);
    // Until the next day (UTC), for everyone in the project.
    expect(await limiter.acquire("bob", "p", 0)).toEqual({ ...budgetGone, retryAfter: 3600 });
    time.wait(60 * 60 * 1000);
    expect((await limiter.acquire("bob", "p", 1000)).ok).toBe(true);
  });

  it("settles on the day it reserved, also past midnight", async () => {
    const time = clock();
    const limiter = await make({ ...limits, perMinute: 0, maxConcurrent: 0 }, time.now);
    time.wait(59 * 60 * 1000);
    const late = await limiter.acquire("ann", "p", 800);
    if (!late.ok) throw new Error("refused");
    time.wait(2 * 60 * 1000);
    await late.settle(900);
    // The new day is untouched.
    expect((await limiter.acquire("bob", "p", 1000)).ok).toBe(true);
  });

  it("keeps a reservation never settled (its server died) counted", async () => {
    const time = clock();
    const limiter = await make({ ...limits, perMinute: 0 }, time.now);
    expect((await limiter.acquire("ann", "p", 600)).ok).toBe(true);
    expect((await limiter.acquire("ann", "p", 300)).ok).toBe(true);
    // Its slots free with their lease; the tokens stay counted (what the
    // vendor billed for it is unknown, the reservation is its most).
    time.wait(10 * 60 * 1000);
    expect((await limiter.acquire("ann", "p", 100)).ok).toBe(true);
    expect(await limiter.acquire("ann", "p", 1)).toMatchObject(budgetGone);
  });

  it("takes no tokens for a request turned away by the rate", async () => {
    const time = clock();
    const limiter = await make({ ...limits, perMinute: 1, maxConcurrent: 0 }, time.now);
    expect((await limiter.acquire("ann", "p", 100)).ok).toBe(true);
    expect(await limiter.acquire("ann", "p", 500)).toMatchObject({ code: "agent_rate_limited" });
    expect((await limiter.acquire("bob", "p", 900)).ok).toBe(true);
  });

  it("has no limit where it is 0", async () => {
    const time = clock();
    const limiter = await make({ perMinute: 0, maxConcurrent: 0, dailyTokens: 0 }, time.now);
    for (let i = 0; i < 20; i++) {
      expect((await limiter.acquire("ann", "p", 10_000_000)).ok).toBe(true);
    }
  });
}
