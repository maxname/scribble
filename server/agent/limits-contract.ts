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
  const none = {
    perMinute: 0,
    maxConcurrent: 0,
    dailyTokensPerProject: 0,
    dailyTokensPerUser: 0,
    dailyTokensTotal: 0,
  };
  const limits = { ...none, perMinute: 3, maxConcurrent: 2, dailyTokensPerProject: 1000 };
  // Each budget alone, at 1000 a day, no other limit.
  const only = {
    project: { ...none, dailyTokensPerProject: 1000 },
    user: { ...none, dailyTokensPerUser: 1000 },
    total: { ...none, dailyTokensTotal: 1000 },
  };
  const codes = {
    project: "agent_budget_exhausted",
    user: "agent_user_budget_exhausted",
    total: "agent_total_budget_exhausted",
  } as const;
  const clock = () => {
    let now = start;
    return { now: () => now, wait: (ms: number) => (now += ms) };
  };
  const budgetGone = { ok: false, code: "agent_budget_exhausted", limit: 1000 };
  const taken = async (limiter: AgentLimiter, user: string, project: string, tokens: number) => {
    const slot = await limiter.acquire(user, project, tokens);
    if (!slot.ok) throw new Error(`refused: ${slot.code}`);
    return slot;
  };

  it("lets a user ask N times a minute, then says when to try again", async () => {
    const time = clock();
    const limiter = await make({ ...limits, maxConcurrent: 0 }, time.now);
    for (let i = 0; i < 3; i++) {
      await (await taken(limiter, "ann", "p", 10)).settle(10);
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
    const limiter = await make(only.project, time.now);
    await taken(limiter, "ann", "p", 600);
    // Nothing spent yet, but 600 are held: 600 more do not fit, for anyone.
    expect(await limiter.acquire("bob", "p", 600)).toEqual({ ...budgetGone, retryAfter: 3600 });
    await taken(limiter, "bob", "p", 400);
    expect(await limiter.acquire("carl", "p", 1)).toMatchObject(budgetGone);
    // Other projects have their own day.
    expect((await limiter.acquire("ann", "other", 1000)).ok).toBe(true);
  });

  it("settles a request at what it is charged: the rest given back", async () => {
    const time = clock();
    const limiter = await make(only.project, time.now);
    const first = await taken(limiter, "ann", "p", 600);
    await first.settle(100);
    // Settled once: a second call changes nothing.
    await first.settle(0);
    const second = await taken(limiter, "bob", "p", 900);
    expect(await limiter.acquire("bob", "p", 1)).toMatchObject(budgetGone);
    // Charged its whole reservation (its usage unknown): nothing comes back.
    await second.settle(900);
    expect(await limiter.acquire("carl", "p", 1)).toMatchObject(budgetGone);
  });

  it("settles once: the same settlement again gives nothing back a second time", async () => {
    const time = clock();
    for (const name of ["project", "user", "total"] as const) {
      const limiter = await make(only[name], time.now);
      // 900 reserved, 100 spent: 800 come back — once, however often it is
      // settled, one after another or at once.
      const slot = await taken(limiter, "ann", "p", 900);
      await slot.settle(100);
      await slot.settle(100);
      await Promise.all([slot.settle(100), slot.settle(0)]);
      await taken(limiter, "ann", "p", 900);
      expect(await limiter.acquire("ann", "p", 1)).toMatchObject({ code: codes[name] });
    }
  });

  it("charges a settlement that comes after its slot's lease ended, once", async () => {
    const time = clock();
    const limiter = await make(
      {
        ...none,
        maxConcurrent: 1,
        dailyTokensPerProject: 1000,
        dailyTokensPerUser: 1000,
        dailyTokensTotal: 1000,
      },
      time.now,
    );
    const slow = await taken(limiter, "ann", "p", 900);
    expect(await limiter.acquire("ann", "p", 50)).toMatchObject({ code: "agent_busy" });
    // The answer outlives its lease: the slot is free again, its tokens are
    // still held.
    time.wait(10 * 60 * 1000);
    const next = await taken(limiter, "ann", "p", 100);
    expect(await limiter.acquire("bob", "q", 1)).toMatchObject({ code: codes.total });
    // It ends now: charged at what it spent, once, in every budget; the slot
    // taken since stays taken.
    await slow.settle(100);
    await slow.settle(100);
    expect(await limiter.acquire("ann", "p", 1)).toMatchObject({ code: "agent_busy" });
    await next.settle(100);
    await taken(limiter, "ann", "p", 800);
    expect(await limiter.acquire("bob", "q", 1)).toMatchObject({ code: codes.total });
  });

  it("keeps requests and settlements at once within the budgets", async () => {
    const time = clock();
    for (const name of ["project", "user", "total"] as const) {
      const limiter = await make(only[name], time.now);
      const user = (i: number) => (name === "user" ? "ann" : `user-${i}`);
      const project = (i: number) => (name === "project" ? "p" : `project-${i}`);
      // The day's budget held by 10 requests of 100.
      const first = await Promise.all(
        Array.from({ length: 10 }, (_, i) => taken(limiter, user(i), project(i), 100)),
      );
      // They settle at 50 each — twice, as a retry would — while 20 more ask
      // for 100.
      const [, later] = await Promise.all([
        Promise.all(first.flatMap((slot) => [slot.settle(50), slot.settle(50)])),
        Promise.all(
          Array.from({ length: 20 }, (_, i) => limiter.acquire(user(10 + i), project(10 + i), 100)),
        ),
      ]);
      const admitted = later.filter((result) => result.ok);
      // No more than the 500 given back were taken again.
      expect(admitted.length).toBeLessThanOrEqual(5);
      expect(later.filter((result) => !result.ok && result.code !== codes[name])).toEqual([]);
      await Promise.all(admitted.map((slot) => slot.settle(100)));
      // Left: exactly 1000 − 10 × 50 − 100 for each admitted.
      const rest = 500 - admitted.length * 100;
      if (rest > 0) await taken(limiter, user(30), project(30), rest);
      expect(await limiter.acquire(user(31), project(31), 1)).toMatchObject({ code: codes[name] });
    }
  });

  it("settles past midnight on its own day only, once", async () => {
    const time = clock();
    const limiter = await make(
      { ...none, dailyTokensPerProject: 1000, dailyTokensPerUser: 1000, dailyTokensTotal: 1000 },
      time.now,
    );
    time.wait(59 * 60 * 1000);
    const late = await taken(limiter, "ann", "p", 900);
    time.wait(2 * 60 * 1000);
    // A new day: its whole budget.
    const fresh = await taken(limiter, "ann", "p", 1000);
    // Yesterday's request ends: settled on its own day — again too —, so
    // nothing comes back today.
    await late.settle(100);
    await late.settle(100);
    expect(await limiter.acquire("ann", "p", 1)).toMatchObject({ code: codes.total });
    await fresh.settle(400);
    await taken(limiter, "ann", "p", 600);
    expect(await limiter.acquire("ann", "p", 1)).toMatchObject({ code: codes.total });
  });

  it("charges what it is told, past the reservation too (the bound failed: logged)", async () => {
    const time = clock();
    const limiter = await make(only.project, time.now);
    await (await taken(limiter, "ann", "p", 100)).settle(100);
    const second = await taken(limiter, "bob", "p", 900);
    await second.settle(950);
    // 100 + 950: over the day's 1000, so nothing more today.
    expect(await limiter.acquire("carl", "p", 0)).toMatchObject(budgetGone);
  });

  it("stops a project's requests for the day once its tokens are spent", async () => {
    const time = clock();
    const limiter = await make(only.project, time.now);
    await (await taken(limiter, "ann", "p", 1000)).settle(1000);
    // Until the next day (UTC), for everyone in the project.
    expect(await limiter.acquire("bob", "p", 0)).toEqual({ ...budgetGone, retryAfter: 3600 });
    time.wait(60 * 60 * 1000);
    expect((await limiter.acquire("bob", "p", 1000)).ok).toBe(true);
  });

  it("settles on the day it reserved, also past midnight", async () => {
    const time = clock();
    const limiter = await make(only.project, time.now);
    time.wait(59 * 60 * 1000);
    const late = await taken(limiter, "ann", "p", 800);
    time.wait(2 * 60 * 1000);
    await late.settle(900);
    // The new day is untouched.
    expect((await limiter.acquire("bob", "p", 1000)).ok).toBe(true);
  });

  it("keeps a reservation never settled (its server died) counted", async () => {
    const time = clock();
    const limiter = await make({ ...only.project, maxConcurrent: 2 }, time.now);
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
    const limiter = await make({ ...only.project, perMinute: 1 }, time.now);
    expect((await limiter.acquire("ann", "p", 100)).ok).toBe(true);
    expect(await limiter.acquire("ann", "p", 500)).toMatchObject({ code: "agent_rate_limited" });
    expect((await limiter.acquire("bob", "p", 900)).ok).toBe(true);
  });

  it("bounds a user's tokens over all their projects, new ones too", async () => {
    const time = clock();
    const limiter = await make(only.user, time.now);
    await taken(limiter, "ann", "p", 600);
    expect(await limiter.acquire("ann", "q", 600)).toEqual({
      ok: false,
      code: "agent_user_budget_exhausted",
      retryAfter: 3600,
      limit: 1000,
    });
    // A project deleted and made anew (a new id) brings no new budget.
    expect(await limiter.acquire("ann", "fresh", 600)).toMatchObject({
      code: "agent_user_budget_exhausted",
    });
    // Others have their own.
    await taken(limiter, "bob", "q", 1000);
    await taken(limiter, "ann", "fresh", 400);
    expect(await limiter.acquire("ann", "another", 1)).toMatchObject({
      code: "agent_user_budget_exhausted",
    });
    // Tomorrow, a new day.
    time.wait(60 * 60 * 1000);
    expect((await limiter.acquire("ann", "p", 1000)).ok).toBe(true);
  });

  it("bounds everyone's tokens together", async () => {
    const time = clock();
    const limiter = await make(only.total, time.now);
    const first = await taken(limiter, "ann", "p", 600);
    expect(await limiter.acquire("bob", "q", 600)).toEqual({
      ok: false,
      code: "agent_total_budget_exhausted",
      retryAfter: 3600,
      limit: 1000,
    });
    // What a request gives back is everyone's again.
    await first.settle(100);
    const second = await taken(limiter, "bob", "q", 900);
    expect(await limiter.acquire("carl", "fresh", 1)).toMatchObject({
      code: "agent_total_budget_exhausted",
    });
    await second.settle(900);
    time.wait(60 * 60 * 1000);
    expect((await limiter.acquire("carl", "fresh", 1000)).ok).toBe(true);
  });

  it("reserves of all three budgets at once and gives back to all three", async () => {
    const time = clock();
    const limiter = await make(
      { ...none, dailyTokensPerProject: 1000, dailyTokensPerUser: 1500, dailyTokensTotal: 2000 },
      time.now,
    );
    const first = await taken(limiter, "ann", "p", 900);
    // The project's budget refuses Ann's next one there, her own budget one
    // elsewhere, everyone's budget Bob's.
    expect(await limiter.acquire("ann", "p", 200)).toMatchObject({ code: codes.project });
    expect(await limiter.acquire("ann", "q", 700)).toMatchObject({ code: codes.user });
    await taken(limiter, "bob", "q", 1000);
    expect(await limiter.acquire("bob", "r", 200)).toMatchObject({ code: codes.total });
    // Settled low, it gives back to every budget it reserved of.
    await first.settle(100);
    await taken(limiter, "ann", "p", 800);
    expect(await limiter.acquire("carl", "r", 101)).toMatchObject({ code: codes.total });
    await taken(limiter, "carl", "r", 100);
  });

  it("refuses for good a request bigger than a whole day's budget", async () => {
    const time = clock();
    for (const name of ["project", "user", "total"] as const) {
      const limiter = await make(only[name], time.now);
      expect(await limiter.acquire("ann", "p", 1001)).toEqual({
        ok: false,
        code: "agent_request_too_large",
        retryAfter: 0,
        limit: 1000,
      });
      // It took nothing.
      expect((await limiter.acquire("ann", "p", 1000)).ok).toBe(true);
    }
  });

  it("never lets requests at once pass a budget", async () => {
    const time = clock();
    for (const name of ["project", "user", "total"] as const) {
      const limiter = await make(only[name], time.now);
      // 30 at once of 100 each (the project's budget: one project; the
      // user's: one user; the total: everyone everywhere).
      const results = await Promise.all(
        Array.from({ length: 30 }, (_, i) =>
          limiter.acquire(
            name === "user" ? "ann" : `user-${i}`,
            name === "project" ? "p" : `project-${i}`,
            100,
          ),
        ),
      );
      expect(results.filter((result) => result.ok)).toHaveLength(10);
      expect(results.filter((result) => !result.ok && result.code === codes[name])).toHaveLength(
        20,
      );
    }
  });

  it("has no limit where it is 0", async () => {
    const time = clock();
    const limiter = await make(none, time.now);
    for (let i = 0; i < 20; i++) {
      expect((await limiter.acquire("ann", "p", 10_000_000)).ok).toBe(true);
    }
  });
}
