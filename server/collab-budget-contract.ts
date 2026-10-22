// What every BudgetStore (collab-budget.ts) does, run against the in-memory
// one (collab-budget.test.ts) and the Redis scripts
// (collab-budget.db.test.ts).

import { expect, it } from "vitest";
import type { BudgetStore, BudgetStoreOptions, Clocks, Reservation } from "./collab-budget.ts";

export interface BudgetHarness {
  store: BudgetStore;
  // Lets this much time pass for the store.
  advance(ms: number): Promise<void>;
}

const LIMIT = 1000;
// Short enough to wait for against Redis' own clock.
const MAX_AGE_MS = 300;
const TTL_MS = 2000;

const clocks = (entries: Record<number, number> = {}): Clocks =>
  new Map(Object.entries(entries).map(([client, clock]) => [Number(client), clock]));

let reservations = 0;
function reservation(
  bytes: number,
  reached: Record<number, number>,
  rest: Partial<Reservation> = {},
): Reservation {
  return {
    bytes,
    clocks: clocks(reached),
    base: 0,
    limit: LIMIT,
    id: `r${++reservations}`,
    ...rest,
  };
}

let documents = 0;
const page = () => `page:contract-${process.pid}-${++documents}`;

export function budgetContract(make: (options: BudgetStoreOptions) => BudgetHarness) {
  const options = { ttlMs: TTL_MS, maxAgeMs: MAX_AGE_MS };

  it("reserves within the limit and refuses past it, from the size where a change is made", async () => {
    const { store } = make(options);
    const [a, b] = [page(), page()];
    expect(await store.reserve(a, reservation(300, { 1: 5 }, { base: 100 }))).toEqual({
      granted: true,
      total: 400,
    });
    expect(await store.reserve(a, reservation(601, { 1: 9 }))).toEqual({
      granted: false,
      total: 400,
    });
    // A kept total is the base from then on.
    expect(await store.reserve(a, reservation(600, { 2: 1 }, { base: 0 }))).toEqual({
      granted: true,
      total: 1000,
    });
    expect((await store.reserve(a, reservation(1, { 2: 2 }))).granted).toBe(false);
    // Each document has its own.
    expect(await store.reserve(b, reservation(600, { 1: 1 }, { base: 100 }))).toEqual({
      granted: true,
      total: 700,
    });
  });

  it("adds what is owed whatever the limit, then refuses what does not fit", async () => {
    const { store } = make(options);
    const name = page();
    const owed = { forced: { bytes: 950, clocks: clocks({ 3: 4 }) } };
    expect(await store.reserve(name, reservation(0, {}, { base: 100, ...owed }))).toEqual({
      granted: true,
      total: 1050,
    });
    expect(await store.reserve(name, reservation(1, { 1: 1 }))).toEqual({
      granted: false,
      total: 1050,
    });
    // Covered by a store, it is dropped like any reservation.
    expect(await store.rebase(name, 980, clocks({ 3: 4 }))).toBe(980);
  });

  it("re-bases on a stored size: what that state holds is dropped, the rest stays counted", async () => {
    const { store } = make(options);
    const name = page();
    await store.reserve(name, reservation(300, { 1: 5 }, { base: 100 }));
    await store.reserve(name, reservation(200, { 2: 3 }));
    // A change of two clients, accepted elsewhere and not merged here yet.
    await store.reserve(name, reservation(100, { 1: 9, 2: 3 }));
    expect(await store.rebase(name, 350, clocks({ 1: 5, 2: 3, 7: 1 }))).toBe(450);
    // Nothing covered twice; a smaller copy makes room.
    expect(await store.rebase(name, 380, clocks({ 1: 9, 2: 3 }))).toBe(380);
    expect(await store.reserve(name, reservation(620, { 1: 10 }))).toEqual({
      granted: true,
      total: 1000,
    });
    // Stored by a replica that has not merged it: it stays counted.
    expect(await store.rebase(name, 380, clocks({ 1: 9, 2: 3 }))).toBe(1000);
  });

  // Round 4 (R4-S1): once a store covered a change, its reservation is gone —
  // the stored size holds it. A copy that has not merged that change must not
  // replace the total with its smaller size.
  it("keeps what a stored state holds when a copy that lacks some of it re-bases", async () => {
    const { store } = make(options);
    const name = page();
    await store.reserve(name, reservation(723, { 1: 1 }, { base: 2 }));
    expect(await store.rebase(name, 725, clocks({ 1: 1 }))).toBe(725);
    // Stale: without client 1's change. The total stays, and so the change
    // that would pass the limit merged with it is refused.
    expect(await store.rebase(name, 2, clocks())).toBe(725);
    expect((await store.reserve(name, reservation(723, { 2: 1 }))).granted).toBe(false);
    // Once it has merged it, it re-bases as any copy.
    expect(await store.rebase(name, 700, clocks({ 1: 1 }))).toBe(700);
  });

  it("keeps a stale copy's own reservations: the stored state does not hold them", async () => {
    const { store } = make(options);
    const name = page();
    await store.reserve(name, reservation(300, { 1: 1 }, { base: 10 }));
    await store.reserve(name, reservation(300, { 2: 1 }));
    // Stored by the copy that has the first change only.
    expect(await store.rebase(name, 310, clocks({ 1: 1 }))).toBe(610);
    // Stored by the copy that has the second only: nothing is dropped.
    expect(await store.rebase(name, 310, clocks({ 2: 1 }))).toBe(610);
    expect(await store.rebase(name, 600, clocks({ 1: 1, 2: 1 }))).toBe(600);
  });

  it("raises the total to what a stale copy holds, with what it lacks of the reservations", async () => {
    const { store } = make(options);
    const name = page();
    await store.reserve(name, reservation(100, { 1: 1 }, { base: 10 }));
    expect(await store.rebase(name, 110, clocks({ 1: 1 }))).toBe(110);
    await store.reserve(name, reservation(50, { 3: 1 }));
    expect(await store.rebase(name, 400, clocks({ 2: 5 }))).toBe(450);
  });

  it("starts from a stored size when nothing was reserved yet", async () => {
    const { store } = make(options);
    const name = page();
    expect(await store.rebase(name, 900, clocks({ 1: 2 }))).toBe(900);
    expect(await store.reserve(name, reservation(101, { 1: 3 }, { base: 0 }))).toEqual({
      granted: false,
      total: 900,
    });
  });

  it("drops what no store covers once it ages out", async () => {
    const { store, advance } = make(options);
    const name = page();
    await store.reserve(name, reservation(300, { 1: 5 }));
    await store.reserve(name, reservation(0, {}, { forced: { bytes: 100, clocks: clocks() } }));
    expect(await store.rebase(name, 50, clocks())).toBe(450);
    await advance(MAX_AGE_MS + 200);
    expect(await store.rebase(name, 50, clocks())).toBe(50);
  });

  it("remembers what a stored state holds as long as it keeps reservations", async () => {
    const { store, advance } = make(options);
    const name = page();
    await store.reserve(name, reservation(300, { 1: 1 }));
    expect(await store.rebase(name, 300, clocks({ 1: 1 }))).toBe(300);
    expect(await store.rebase(name, 5, clocks())).toBe(300);
    // Past that, a copy that has not merged a change by then is a lost relay.
    await advance(MAX_AGE_MS + 200);
    expect(await store.rebase(name, 5, clocks())).toBe(5);
  });

  it("forgets a document's total once it was not used for its time to live", async () => {
    const { store, advance } = make({ ...options, ttlMs: MAX_AGE_MS });
    const name = page();
    expect((await store.reserve(name, reservation(900, { 1: 1 }))).total).toBe(900);
    await advance(MAX_AGE_MS + 200);
    expect(await store.reserve(name, reservation(900, { 1: 2 }, { base: 50 }))).toEqual({
      granted: true,
      total: 950,
    });
  });

  it("counts reservations past the most it keeps apart together, until they age out", async () => {
    const { store, advance } = make({ ...options, maxReservations: 2 });
    const name = page();
    for (let clock = 1; clock <= 4; clock++) {
      await store.reserve(name, reservation(100, { 1: clock }));
    }
    // The first two are covered; the rest cannot tell which changes they were.
    expect(await store.rebase(name, 10, clocks({ 1: 4 }))).toBe(210);
    await advance(MAX_AGE_MS + 200);
    expect(await store.rebase(name, 10, clocks({ 1: 4 }))).toBe(10);
  });
}
