import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { BUDGET_UNAVAILABLE, DOCUMENT_TOO_LARGE } from "../shared/collab-limits.ts";
import { META, PAGE_SCHEMA, SCHEMA_KEY } from "../shared/page-schema.ts";
import { type CollabContext, createCollabHooks } from "./collab.ts";
import {
  type BudgetStore,
  memoryBudgetStore,
  redisBudgetStore,
  sharedBudget,
} from "./collab-budget.ts";
import { budgetContract } from "./collab-budget-contract.ts";
import { DocumentSizes } from "./document-size.ts";
import { updateGrowth } from "./update-growth.ts";

const NAME = "page:3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const OTHER = "page:7d1e2f3a-4b5c-4d6e-9f7a-8b9c0d1e2f3a";
const PROJECT = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const user = { id: "u1", name: "dev", email: "dev@scribble.test" };

describe("memoryBudgetStore", () => {
  budgetContract((options) => {
    let now = 1_000_000;
    return {
      store: memoryBudgetStore({ ...options, now: () => now }),
      advance: async (ms) => {
        now += ms;
      },
    };
  });
});

// A change made on another client's copy: `size` characters under `key`.
function change(key: string, size: number, doc = new Y.Doc()): Uint8Array {
  const before = Y.encodeStateVector(doc);
  doc.getMap("nodes").set(key, "x".repeat(size));
  return Y.encodeStateAsUpdate(doc, before);
}

describe("redisBudgetStore", () => {
  it("loads a script Redis does not have (yet, or after a restart) and runs it by its hash after", async () => {
    const loaded = new Set<string>();
    const redis = {
      evalsha: vi.fn(async (sha: string) => {
        if (!loaded.has(sha)) throw new Error("NOSCRIPT No matching script. Please use EVAL.");
        return [1, 15];
      }),
      eval: vi.fn(async (script: string) => {
        loaded.add(createHash("sha1").update(script).digest("hex"));
        return [1, 15];
      }),
      hvals: vi.fn(async () => ["15"]),
      ping: async () => "PONG",
    };
    const store = redisBudgetStore(redis);
    const reservation = { bytes: 10, clocks: new Map([[1, 1]]), base: 5, limit: 100, id: "a" };
    expect(await store.reserve("page:x", reservation)).toEqual({ granted: true, total: 15 });
    expect(await store.reserve("page:x", reservation)).toEqual({ granted: true, total: 15 });
    expect(redis.eval).toHaveBeenCalledOnce();
    expect(redis.evalsha).toHaveBeenCalledTimes(2);
    expect(redis.evalsha).toHaveBeenLastCalledWith(
      expect.any(String),
      1,
      "scribble:collab:size:page:x",
      10,
      " 1 1",
      5,
      100,
      "a",
      0,
      "",
      expect.any(Number),
      expect.any(Number),
    );
  });

  it("passes other errors on", async () => {
    const redis = {
      evalsha: async () => {
        throw new Error("connection is closed");
      },
      eval: vi.fn(),
      hvals: async () => [],
      ping: async () => "PONG",
    };
    const store = redisBudgetStore(redis);
    await expect(store.rebase("page:x", 7, new Map())).rejects.toThrow("connection is closed");
    expect(redis.eval).not.toHaveBeenCalled();
  });
});

// A change as the hooks count it: here, its update's size (the bound of
// update-growth.ts is tested there), and the clocks it reaches.
function counted(update: Uint8Array) {
  return { bytes: update.byteLength, clocks: Y.parseUpdateMeta(update).to };
}

// Lets promises settled meanwhile run their callbacks.
const tick = () => new Promise((resolve) => setImmediate(resolve));

describe("sharedBudget", () => {
  function setup(store: BudgetStore, timeoutMs = 50) {
    const clock = { now: 0 };
    const warn = vi.fn();
    const budget = sharedBudget({
      store,
      limit: 1000,
      maxUnsharedBytes: 300,
      warn,
      now: () => clock.now,
      timeoutMs,
      retryMs: 5000,
      replica: "here",
    });
    return { budget, clock, warn };
  }
  // A store that fails while `down` is set.
  function flaky(down = true) {
    const inner = memoryBudgetStore();
    const state = { down };
    const fail = () => Promise.reject(new Error("redis is down"));
    const store = {
      reserve: vi.fn((name: string, reservation: Parameters<BudgetStore["reserve"]>[1]) =>
        state.down ? fail() : inner.reserve(name, reservation),
      ),
      rebase: vi.fn((name: string, bytes: number, stateVector: ReadonlyMap<number, number>) =>
        state.down ? fail() : inner.rebase(name, bytes, stateVector),
      ),
      ping: vi.fn(() => (state.down ? fail() : Promise.resolve())),
    };
    return { store, state };
  }

  it("reserves a change with the clocks it reaches, from the copy's size", async () => {
    const inner = memoryBudgetStore();
    const store = { reserve: vi.fn(inner.reserve), rebase: vi.fn(inner.rebase) };
    const { budget } = setup(store);
    const source = new Y.Doc();
    const update = change("a", 500, source);
    expect(await budget.reserve(NAME, counted(update), 100)).toBe("granted");
    expect(store.reserve).toHaveBeenCalledWith(NAME, {
      bytes: update.byteLength,
      clocks: new Map([[source.clientID, 1]]),
      base: 100,
      limit: 1000,
      id: "here:1",
    });
    expect(await budget.reserve(NAME, counted(change("b", 500, source)), 100)).toBe("over");
  });

  it("re-bases with the copy's state vector, read with its size", async () => {
    const inner = memoryBudgetStore();
    const store = { reserve: vi.fn(inner.reserve), rebase: vi.fn(inner.rebase) };
    const { budget } = setup(store);
    const document = new Y.Doc();
    document.getMap("nodes").set("a", 1);
    const done = budget.rebase(document, NAME, 123);
    // Read before anything else could change the copy.
    document.getMap("nodes").set("b", 2);
    await done;
    expect(store.rebase).toHaveBeenCalledWith(NAME, 123, new Map([[document.clientID, 1]]));
  });

  it("checks only the copy while the store fails, accepts a bounded amount and owes it to the total", async () => {
    const { store, state } = flaky(false);
    const { budget, clock, warn } = setup(store);
    await tick();
    state.down = true;
    const source = new Y.Doc();
    const first = change("a", 150, source);
    expect(await budget.reserve(NAME, counted(first), 0)).toBe("granted");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("redis is down"));
    expect(await budget.reserve(NAME, counted(change("b", 100, source)), 0)).toBe("granted");
    // Past the allowance: refused, without asking the store again meanwhile.
    expect(await budget.reserve(NAME, counted(change("c", 100, source)), 0)).toBe("unavailable");
    expect(store.reserve).toHaveBeenCalledOnce();
    await budget.rebase(new Y.Doc(), NAME, 10);
    expect(store.rebase).not.toHaveBeenCalled();

    // Back: the next reservation adds what was accepted without it.
    state.down = false;
    clock.now += 5000;
    expect(await budget.reserve(NAME, counted(change("d", 10, source)), 0)).toBe("granted");
    const sent = store.reserve.mock.calls[1]?.[1];
    expect(sent?.forced?.bytes).toBeGreaterThan(250);
    expect(sent?.forced?.clocks).toEqual(new Map([[source.clientID, 2]]));
    expect(await budget.reserve(NAME, counted(change("e", 10, source)), 0)).toBe("granted");
    expect(store.reserve.mock.calls[2]?.[1].forced).toBeUndefined();
  });

  // The audit's probe (round 4, R4-S2), on the budget: what was accepted
  // without it was owed per Y.Doc; it is owed per document (by name).
  it("keeps what it accepted without the budget per document", async () => {
    const { store, state } = flaky(false);
    const { budget } = setup(store);
    expect(await budget.reserve(NAME, counted(change("a", 10)), 0)).toBe("granted");
    state.down = true;
    expect(await budget.reserve(NAME, counted(change("b", 200)), 0)).toBe("granted");
    expect(await budget.reserve(NAME, counted(change("c", 200)), 0)).toBe("unavailable");
    // Each document has its own.
    expect(await budget.reserve(OTHER, counted(change("d", 200)), 0)).toBe("granted");
  });

  // A replica started anew (or a budget that has not answered yet) cannot
  // tell what it accepted before without the budget.
  it("accepts no growth without the budget before it has reached it once", async () => {
    const { store, state } = flaky();
    const { budget, clock, warn } = setup(store);
    expect(await budget.reserve(NAME, counted(change("a", 10)), 0)).toBe("unavailable");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("not reached it since"));
    clock.now += 5000;
    state.down = false;
    expect(await budget.reserve(NAME, counted(change("b", 10)), 0)).toBe("granted");
    state.down = true;
    clock.now += 5000;
    expect(await budget.reserve(NAME, counted(change("c", 10)), 0)).toBe("granted");
  });

  it("asks the store when it starts: reached then, it may accept growth without it later", async () => {
    const { store, state } = flaky(false);
    const { budget } = setup(store);
    expect(store.ping).toHaveBeenCalledOnce();
    await tick();
    state.down = true;
    expect(await budget.reserve(NAME, counted(change("a", 10)), 0)).toBe("granted");
  });

  it("hands what it owes to the total once the budget is back, for every document", async () => {
    const { store, state } = flaky(false);
    const { budget, clock } = setup(store);
    await tick();
    state.down = true;
    const source = new Y.Doc();
    expect(await budget.reserve(OTHER, counted(change("b", 250, source)), 40)).toBe("granted");
    clock.now += 5000;
    state.down = false;
    // Back, for one document: the others' debts are handed over too.
    expect(await budget.reserve(NAME, counted(change("c", 10)), 0)).toBe("granted");
    await vi.waitFor(() =>
      expect(store.reserve).toHaveBeenCalledWith(OTHER, {
        bytes: 0,
        clocks: new Map(),
        base: 40,
        limit: 1000,
        id: expect.any(String),
        forced: { bytes: expect.any(Number), clocks: new Map([[source.clientID, 1]]) },
      }),
    );
    // Handed over: the next outage has its allowance.
    state.down = true;
    clock.now += 5000;
    expect(await budget.reserve(OTHER, counted(change("d", 250)), 40)).toBe("granted");
  });

  it("owes again what it could not hand over", async () => {
    const { store, state } = flaky(false);
    const { budget, clock } = setup(store);
    await tick();
    state.down = true;
    expect(await budget.reserve(NAME, counted(change("a", 150)), 0)).toBe("granted");
    clock.now += 5000;
    // Still down: the debt is kept, and it counts against the allowance.
    expect(await budget.reserve(NAME, counted(change("b", 150)), 0)).toBe("unavailable");
    clock.now += 5000;
    state.down = false;
    expect(await budget.reserve(NAME, counted(change("c", 10)), 0)).toBe("granted");
    expect(store.reserve.mock.calls.at(-1)?.[1].forced?.bytes).toBeGreaterThan(150);
  });

  it("counts what it is handing over against the allowance until the store answers", async () => {
    let answer: (() => void) | undefined;
    const store = {
      // Handing over hangs, then fails; anything else fails at once.
      reserve: vi.fn(async (_name: string, reservation: Parameters<BudgetStore["reserve"]>[1]) => {
        if (reservation.forced) {
          await new Promise<void>((resolve) => {
            answer = resolve;
          });
        }
        throw new Error("redis is down");
      }),
      rebase: async () => 0,
      ping: async () => {},
    };
    const { budget } = setup(store, 1000);
    await tick();
    budget.grew(NAME, 250, new Map([[7, 1]]), 0);
    // On its way, and owed again should it fail: only 50 more may be
    // accepted meanwhile.
    expect(await budget.reserve(NAME, counted(change("a", 100)), 0)).toBe("unavailable");
    answer?.();
    await tick();
    expect(await budget.reserve(NAME, counted(change("b", 100)), 0)).toBe("unavailable");
  });

  it("takes a store that does not answer in time as unavailable", async () => {
    const never = {
      reserve: () => new Promise<never>(() => {}),
      rebase: () => new Promise<never>(() => {}),
      ping: async () => {},
    };
    const { budget, warn } = setup(never, 20);
    await tick();
    expect(await budget.reserve(NAME, counted(change("a", 100)), 0)).toBe("granted");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("no answer in 20 ms"));
  });

  it("adds growth no reservation stands for, whatever the limit", async () => {
    const inner = memoryBudgetStore();
    const store = { reserve: vi.fn(inner.reserve), rebase: vi.fn(inner.rebase) };
    const { budget } = setup(store);
    const clocks = new Map([[7, 3]]);
    budget.grew(NAME, 1500, clocks, 40);
    await vi.waitFor(() => expect(store.reserve).toHaveBeenCalled());
    expect(store.reserve.mock.calls[0]?.[1]).toMatchObject({
      bytes: 0,
      base: 40,
      forced: { bytes: 1500, clocks },
    });
    expect(
      (await inner.reserve(NAME, { bytes: 0, clocks, base: 0, limit: 0, id: "x" })).total,
    ).toBe(1540);
  });
});

// Replicas of one document: each has its own copy and these hooks, and they
// share a budget store (Redis in production). Messages are handled as
// Hocuspocus handles them: checked, applied, checked again.
function replica(
  store: BudgetStore | undefined,
  {
    limit = 1200,
    content = "",
    text = 0,
    unshared = undefined as number | undefined,
    now = Date.now,
  } = {},
) {
  const closes: Array<[number, string]> = [];
  const hooks = createCollabHooks({
    verifyToken: async () => ({ user, expiresAt: Date.now() + 60_000 }),
    now,
    getDocumentAccess: async () => ({ role: "editor", projectId: PROJECT, deleted: false }),
    maxDocumentBytes: limit,
    maxMessageBytes: limit,
    maxPendingBytes: 256,
    warn: () => {},
    // Measured again as soon as the estimate says full.
    sizes: new DocumentSizes({ remeasureMs: 0 }),
    ...(store && { budget: store }),
    ...(unshared !== undefined && { maxUnsharedBytes: unshared }),
  });
  const connection = {
    readOnly: false,
    webSocket: { close: (code: number, reason: string) => closes.push([code, reason]) },
  };
  // The page as this replica opens it: a Y.Doc of its own.
  const open = (doc: Y.Doc) => {
    const message = (update: Uint8Array, readOnly = false) => ({
      documentName: NAME,
      document: doc,
      update: frame(update),
      connection: readOnly ? { ...connection, readOnly } : connection,
      context: {
        user,
        role: "editor",
        projectId: PROJECT,
        session: { expiresAt: Date.now() + 60_000 },
      } as CollabContext,
    });
    const handle = async (update: Uint8Array, readOnly = false) => {
      const data = message(update, readOnly);
      await hooks.beforeHandleMessage(data);
      Y.applyUpdate(doc, update, { source: "connection", connection: data.connection });
      await hooks.afterHandleMessage(data);
    };
    // A change from another replica, as the Redis extension applies it.
    const relay = (update: Uint8Array) => Y.applyUpdate(doc, update, { source: "redis" });
    const size = () => Y.encodeStateAsUpdate(doc).byteLength;
    const load = () => hooks.afterLoadDocument({ document: doc, documentName: NAME });
    // A client's copy, to make changes to what this replica has.
    const client = () => {
      const copy = new Y.Doc();
      Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
      return copy;
    };
    // Unloaded and loaded again (from what it holds): a new Y.Doc.
    const reload = () => {
      const again = new Y.Doc();
      Y.applyUpdate(again, Y.encodeStateAsUpdate(doc));
      doc.destroy();
      return open(again);
    };
    return { doc, hooks, handle, relay, size, closes, load, client, reload };
  };
  const doc = new Y.Doc();
  // What it was loaded with (all replicas load the same stored state).
  Y.applyUpdate(doc, stored(content, text));
  return open(doc);
}

// What a change to a client's copy sends.
function edit(copy: Y.Doc, change: (nodes: Y.Map<unknown>) => void): Uint8Array {
  const before = Y.encodeStateVector(copy);
  change(copy.getMap("nodes"));
  return Y.encodeStateAsUpdate(copy, before);
}

const stateVector = (doc: Y.Doc) => Y.decodeStateVector(Y.encodeStateVector(doc));

const storedStates = new Map<string, Uint8Array>();
// A page as stored: a long value, and a text of `text` characters. Stored
// at the current page schema (as every page is once a server has loaded it):
// loading it converts nothing.
function stored(content: string, text = 0): Uint8Array {
  const key = `${text} ${content}`;
  let state = storedStates.get(key);
  if (!state) {
    const doc = new Y.Doc();
    doc.getMap(META).set(SCHEMA_KEY, PAGE_SCHEMA);
    if (content) doc.getMap("nodes").set("old", content);
    if (text) doc.getText("t").insert(0, "d".repeat(text));
    state = Y.encodeStateAsUpdate(doc);
    storedStates.set(key, state);
  }
  return state;
}

// A Yjs update framed as the provider sends one (Sync, step Update).
function frame(update: Uint8Array): Uint8Array {
  const varUint = (value: number) => {
    const bytes: number[] = [];
    let rest = value;
    while (rest > 0x7f) {
      bytes.push((rest & 0x7f) | 0x80);
      rest = Math.floor(rest / 128);
    }
    bytes.push(rest);
    return bytes;
  };
  const name = new TextEncoder().encode(NAME);
  return Uint8Array.from([
    ...varUint(name.length),
    ...name,
    0,
    2,
    ...varUint(update.length),
    ...update,
  ]);
}

// The audit's probe (round 3, R3-S1): two replicas with a limit of 1200
// bytes each accept a change of about 700 bytes; once Redis relays them,
// both copies hold both.
describe("changes accepted by different replicas, merged", () => {
  const ua = change("a", 700);
  const ub = change("b", 700);

  it("went past the limit when each replica checked only its own copy", async () => {
    const [a, b] = [replica(undefined), replica(undefined)];
    await Promise.all([a.load(), b.load()]);
    await a.handle(ua);
    await b.handle(ub);
    a.relay(ub);
    b.relay(ua);
    expect([a.size(), b.size()].every((bytes) => bytes > 1200)).toBe(true);
  });

  it("stay within the limit with the shared budget: the second is refused", async () => {
    const store = memoryBudgetStore();
    const [a, b] = [replica(store), replica(store)];
    await Promise.all([a.load(), b.load()]);
    await a.handle(ua);
    await expect(b.handle(ub)).rejects.toMatchObject(DOCUMENT_TOO_LARGE);
    expect(b.closes).toEqual([[DOCUMENT_TOO_LARGE.code, DOCUMENT_TOO_LARGE.reason]]);
    expect(b.doc.getMap("nodes").has("b")).toBe(false);
    // The relay, however late: both copies are the one accepted change.
    b.relay(ua);
    expect([a.size(), b.size()]).toEqual([a.size(), a.size()]);
    expect(a.size()).toBeLessThanOrEqual(1200);
  });

  // The audit's probe (round 4, R4-S1): A's change is stored, so its
  // reservation is dropped — the stored size holds it. B has not merged it:
  // refused at first, B's copy is measured and the total re-based on it
  // before B asks again, which must not forget A's change.
  it("keeps a stored change counted when a replica that has not merged it re-bases", async () => {
    const store = memoryBudgetStore();
    const [a, b] = [replica(store), replica(store)];
    await Promise.all([a.load(), b.load()]);
    await a.handle(ua);
    a.hooks.documentStored(a.doc, NAME, a.size());
    await new Promise((resolve) => setImmediate(resolve));
    await expect(b.handle(ub)).rejects.toMatchObject(DOCUMENT_TOO_LARGE);
    expect(b.closes).toEqual([[DOCUMENT_TOO_LARGE.code, DOCUMENT_TOO_LARGE.reason]]);
    expect(b.doc.getMap("nodes").has("b")).toBe(false);
    b.relay(ua);
    expect(b.size()).toBe(a.size());
    expect(a.size()).toBeLessThanOrEqual(1200);
    // Once B has merged it, B's stores re-base the total as A's do.
    b.hooks.documentStored(b.doc, NAME, b.size());
    await new Promise((resolve) => setImmediate(resolve));
    expect(await store.rebase(NAME, b.size(), stateVector(b.doc))).toBe(b.size());
  });

  it("keeps what another replica accepted counted, whichever replica stores first", async () => {
    const store = memoryBudgetStore();
    const [a, b] = [replica(store), replica(store)];
    await Promise.all([a.load(), b.load()]);
    await a.handle(change("a", 400));
    await b.handle(change("b", 400));
    // B stores before A's change reached it.
    b.hooks.documentStored(b.doc, NAME, b.size());
    await new Promise((resolve) => setImmediate(resolve));
    expect(await store.rebase(NAME, b.size(), stateVector(b.doc))).toBeGreaterThan(b.size() + 400);
    // B's copy has room; the merged document has not.
    await expect(b.handle(change("c", 400))).rejects.toMatchObject(DOCUMENT_TOO_LARGE);
    // Once A's change is merged and stored, it is counted once.
    b.relay(Y.encodeStateAsUpdate(a.doc));
    expect(await store.rebase(NAME, b.size(), stateVector(b.doc))).toBe(b.size());
  });

  it("lets deletions that free room and a fresh client's handshake through a full total", async () => {
    const memory = memoryBudgetStore();
    const store = { reserve: vi.fn(memory.reserve), rebase: vi.fn(memory.rebase) };
    const content = "o".repeat(400);
    const [a, b] = [replica(store, { content }), replica(store, { content })];
    await Promise.all([a.load(), b.load()]);
    await a.handle(change("a", 700));
    expect(store.reserve).toHaveBeenCalledOnce();

    const editor = b.client();
    await b.handle(edit(editor, (nodes) => nodes.delete("old")));
    await b.handle(Y.encodeStateAsUpdate(new Y.Doc()));
    expect(b.closes).toEqual([]);
    expect(b.doc.getMap("nodes").has("old")).toBe(false);
    // What the deletion adds (its run in the delete set) is added to the
    // total whatever the limit; the handshake adds nothing.
    await vi.waitFor(() => expect(store.reserve).toHaveBeenCalledTimes(2));
    expect(store.reserve.mock.calls[1]?.[1]).toMatchObject({
      bytes: 0,
      forced: { bytes: expect.any(Number) },
    });

    // The deletion made room: measured, B's copy re-bases the total, which
    // keeps A's change, not merged here yet.
    await b.handle(edit(editor, (nodes) => nodes.set("b", "x".repeat(100))));
    expect(b.closes).toEqual([]);
    a.relay(Y.encodeStateAsUpdate(b.doc));
    b.relay(Y.encodeStateAsUpdate(a.doc));
    expect(a.size()).toBe(b.size());
    expect(a.size()).toBeLessThanOrEqual(1200);
  });

  // The audit's probe (round 4, R4-S4): two replicas each delete the same
  // value and add one of their own. On each copy the change frees more than
  // it adds; merged, the value is freed once and both additions stay.
  it("counts what a change adds whatever it frees: one freed value is no room for two", async () => {
    const content = "o".repeat(1000);
    const store = memoryBudgetStore();
    const [a, b] = [replica(store, { content }), replica(store, { content })];
    await Promise.all([a.load(), b.load()]);
    a.hooks.documentStored(a.doc, NAME, a.size());
    b.hooks.documentStored(b.doc, NAME, b.size());
    await new Promise((resolve) => setImmediate(resolve));
    const replace = (copy: Y.Doc, key: string) =>
      edit(copy, (nodes) => {
        copy.transact(() => {
          nodes.delete("old");
          nodes.set(key, "y".repeat(700));
        });
      });
    const [one, two] = [replace(a.client(), "a"), replace(b.client(), "b")];
    for (const [copy, update] of [
      [a, one],
      [b, two],
    ] as const) {
      const { adds, frees } = updateGrowth(copy.doc, update);
      expect(adds).toBeLessThan(frees);
      await copy.handle(update).catch(() => {});
    }
    expect(b.closes).toEqual([[DOCUMENT_TOO_LARGE.code, DOCUMENT_TOO_LARGE.reason]]);
    a.relay(Y.encodeStateAsUpdate(b.doc));
    b.relay(Y.encodeStateAsUpdate(a.doc));
    expect(a.size()).toBe(b.size());
    expect(a.size()).toBeLessThanOrEqual(1200);
  });

  it("cleans a full document up by deletions, which make room for changes once measured", async () => {
    const content = "o".repeat(1000);
    const store = memoryBudgetStore();
    const a = replica(store, { content });
    await a.load();
    a.hooks.documentStored(a.doc, NAME, a.size());
    await new Promise((resolve) => setImmediate(resolve));
    const editor = a.client();
    // Replacing the value would leave the document smaller, but what it adds
    // is counted before what it frees is (another replica may free it too).
    await expect(
      a.handle(
        edit(editor, (nodes) => {
          editor.transact(() => {
            nodes.delete("old");
            nodes.set("a", "y".repeat(700));
          });
        }),
      ),
    ).rejects.toMatchObject(DOCUMENT_TOO_LARGE);
    // A deletion alone always passes.
    const cleaner = a.client();
    await a.handle(edit(cleaner, (nodes) => nodes.delete("old")));
    expect(a.doc.getMap("nodes").has("old")).toBe(false);
    await a.handle(edit(cleaner, (nodes) => nodes.set("a", "y".repeat(700))));
    expect(a.doc.getMap("nodes").get("a")).toBe("y".repeat(700));
    expect(a.closes).toEqual([[DOCUMENT_TOO_LARGE.code, DOCUMENT_TOO_LARGE.reason]]);
    expect(a.size()).toBeLessThanOrEqual(1200);
  });

  // Round 3 follow-up: deletions were never reserved, but Yjs encodes a
  // document larger after deletions that split runs.
  it("reserves what deletions that split runs add, refused when the merged document has no room", async () => {
    const limit = 6000;
    const deleteEveryOther = (copy: Y.Doc) => {
      const before = Y.encodeStateVector(copy);
      copy.transact(() => {
        for (let i = 0; i < 150; i++) copy.getText("t").delete(i, 1);
      });
      return Y.encodeStateAsUpdate(copy, before);
    };
    // Without the shared budget, each copy has room and the merged one not.
    const [x, y] = [
      replica(undefined, { limit, text: 300 }),
      replica(undefined, { limit, text: 300 }),
    ];
    await Promise.all([x.load(), y.load()]);
    await x.handle(change("a", 3500));
    await y.handle(deleteEveryOther(y.client()));
    y.relay(Y.encodeStateAsUpdate(x.doc));
    expect(y.size()).toBeGreaterThan(limit);

    const store = memoryBudgetStore();
    const [a, b] = [replica(store, { limit, text: 300 }), replica(store, { limit, text: 300 })];
    await Promise.all([a.load(), b.load()]);
    await a.handle(change("a", 3500));
    await expect(b.handle(deleteEveryOther(b.client()))).rejects.toMatchObject(DOCUMENT_TOO_LARGE);
    expect(b.doc.getText("t").length).toBe(300);
    b.relay(Y.encodeStateAsUpdate(a.doc));
    expect(b.size()).toBeLessThanOrEqual(limit);
  });

  it("leaves read-only connections to Hocuspocus, which drops their changes", async () => {
    const memory = memoryBudgetStore();
    const store = { reserve: vi.fn(memory.reserve), rebase: vi.fn(memory.rebase) };
    const a = replica(store);
    await a.load();
    const data = {
      documentName: NAME,
      document: a.doc,
      update: frame(change("a", 1000)),
      connection: { readOnly: true, webSocket: { close: vi.fn() } },
      context: {
        user,
        role: "viewer",
        projectId: PROJECT,
        session: { expiresAt: Date.now() + 60_000 },
      } as CollabContext,
    };
    await expect(a.hooks.beforeHandleMessage(data)).resolves.toBeUndefined();
    expect(store.reserve).not.toHaveBeenCalled();
  });

  it("re-bases the total on this copy when deletions here made room", async () => {
    const a = replica(memoryBudgetStore(), { content: "o".repeat(500) });
    await a.load();
    const editor = a.client();
    await a.handle(edit(editor, (nodes) => nodes.set("a", "x".repeat(500))));
    await a.handle(edit(editor, (nodes) => nodes.delete("old")));
    // The total still counts the deleted text: re-based, it does not.
    await a.handle(edit(editor, (nodes) => nodes.set("b", "x".repeat(500))));
    expect(a.closes).toEqual([]);
    expect(a.doc.getMap("nodes").has("b")).toBe(true);
  });

  it("re-bases the total at every store, on the state stored", async () => {
    const memory = memoryBudgetStore();
    const store = { reserve: vi.fn(memory.reserve), rebase: vi.fn(memory.rebase) };
    const a = replica(store);
    await a.load();
    await a.handle(change("a", 300));
    a.hooks.documentStored(a.doc, NAME, a.size());
    expect(store.rebase).toHaveBeenCalledWith(NAME, a.size(), stateVector(a.doc));
    const empty = { bytes: 0, clocks: new Map(), base: 0, limit: 0, id: "x" };
    expect(await memory.reserve(NAME, empty)).toEqual({ granted: true, total: a.size() });
  });

  it("counts changes that waited for missing ones when they are applied at last", async () => {
    const memory = memoryBudgetStore();
    const store = { reserve: vi.fn(memory.reserve), rebase: vi.fn(memory.rebase) };
    const a = replica(store);
    await a.load();
    const other = new Y.Doc();
    const updates: Uint8Array[] = [];
    other.on("update", (update: Uint8Array) => updates.push(update));
    other.getMap("nodes").set("first", 1);
    other.getMap("nodes").set("later", "w".repeat(200));
    const [first, later] = updates as [Uint8Array, Uint8Array];
    // The later change reaches this replica first (from another one).
    a.relay(later);
    a.relay(first);
    await vi.waitFor(() => expect(store.reserve).toHaveBeenCalledOnce());
    const sent = store.reserve.mock.calls[0]?.[1];
    expect(sent?.bytes).toBe(0);
    expect(sent?.forced?.bytes).toBeGreaterThan(200);
    expect(sent?.forced?.clocks).toEqual(new Map([[other.clientID, 2]]));
  });
});

// The audit's probe (round 4, R4-S2) on the hooks: what a replica accepts
// while the shared budget is unavailable is owed by the page, so neither a
// page unloaded and loaded again (a new Y.Doc) nor a replica started anew
// gets a new allowance before the budget answers.
describe("growth accepted while the shared budget is unavailable", () => {
  function outage(down = false) {
    const inner = memoryBudgetStore();
    const state = { down };
    const fail = () => Promise.reject(new Error("redis is down"));
    const store: BudgetStore = {
      reserve: (name, reservation) => (state.down ? fail() : inner.reserve(name, reservation)),
      rebase: (name, bytes, stateVector) =>
        state.down ? fail() : inner.rebase(name, bytes, stateVector),
      ping: () => (state.down ? fail() : Promise.resolve()),
    };
    return { store, state };
  }

  it("is owed by the page, not its Y.Doc: loaded again, the page has no new allowance", async () => {
    const { store, state } = outage();
    const a = replica(store, { limit: 3000, unshared: 900 });
    await a.load();
    await tick();
    state.down = true;
    await a.handle(change("a", 700));
    expect(a.closes).toEqual([]);
    const again = a.reload();
    await again.load();
    await expect(again.handle(change("b", 700))).rejects.toMatchObject(BUDGET_UNAVAILABLE);
    expect(again.doc.getMap("nodes").has("b")).toBe(false);
  });

  it("is not granted to a replica started anew before the budget answers; deletions pass", async () => {
    const { store } = outage(true);
    const a = replica(store, { limit: 3000, unshared: 900, content: "o".repeat(400) });
    await a.load();
    await tick();
    await expect(a.handle(change("a", 100))).rejects.toMatchObject(BUDGET_UNAVAILABLE);
    const editor = a.client();
    await a.handle(edit(editor, (nodes) => nodes.delete("old")));
    expect(a.doc.getMap("nodes").has("old")).toBe(false);
  });

  // A change the replica cannot check is not one over the limit: it is
  // refused for now (the client keeps it and sends it again), and taken once
  // the budget answers again.
  it("refuses growth it cannot check for now, apart from growth past the limit", async () => {
    const { store, state } = outage();
    const clock = { offset: 0 };
    const a = replica(store, { limit: 3000, unshared: 900, now: () => Date.now() + clock.offset });
    await a.load();
    await tick();
    state.down = true;
    await a.handle(change("a", 700));
    const later = change("b", 700);
    await expect(a.handle(later)).rejects.toMatchObject(BUDGET_UNAVAILABLE);
    expect(a.closes).toEqual([[BUDGET_UNAVAILABLE.code, BUDGET_UNAVAILABLE.reason]]);
    expect(a.doc.getMap("nodes").has("b")).toBe(false);

    // Back (asked again once its retry period is over): the same change goes in.
    state.down = false;
    clock.offset += 5000;
    await a.handle(later);
    expect(a.doc.getMap("nodes").has("b")).toBe(true);
    // Past the limit: refused for good.
    await expect(a.handle(change("c", 2000))).rejects.toMatchObject(DOCUMENT_TOO_LARGE);
    expect(a.closes.at(-1)).toEqual([DOCUMENT_TOO_LARGE.code, DOCUMENT_TOO_LARGE.reason]);
  });
});
