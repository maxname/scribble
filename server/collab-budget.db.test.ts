// The shared size budget on the docker compose Redis (as the server reaches
// it: through the Hocuspocus extension's client), under a key prefix of its
// own that is deleted afterwards: the store's scripts, then two collab
// servers relaying a page to each other over Redis, with the real provider.

import { randomBytes } from "node:crypto";
import { Database } from "@hocuspocus/extension-database";
import { Redis } from "@hocuspocus/extension-redis";
import { HocuspocusProvider, HocuspocusProviderWebsocket } from "@hocuspocus/provider";
import { Server } from "@hocuspocus/server";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { type CollabRefusal, collabRefusal } from "../src/collab/refusal.ts";
import { type CollabContext, createCollabHooks } from "./collab.ts";
import { redisBudgetStore } from "./collab-budget.ts";
import { budgetContract } from "./collab-budget-contract.ts";
import { loadConfig } from "./config.ts";
import { DocumentSizes } from "./document-size.ts";

const { redis } = loadConfig(process.env);
const connection = {
  host: redis.host,
  port: redis.port,
  ...(redis.password ? { options: { password: redis.password } } : {}),
};
const prefix = `scribble-test-${randomBytes(4).toString("hex")}`;
const keys = new Redis({ ...connection, prefix });

afterAll(async () => {
  const left = await keys.pub.keys(`${prefix}*`);
  if (left.length > 0) await keys.pub.del(...left);
  keys.pub.disconnect();
  keys.sub.disconnect();
});

describe("redisBudgetStore", () => {
  let run = 0;
  budgetContract((options) => ({
    store: redisBudgetStore(keys.pub, { ...options, prefix: `${prefix}:size:${run++}:` }),
    advance: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }));
});

const PROJECT = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const PAGE = "page:3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const LIMIT = 64 * 1024;

async function waitFor(predicate: () => boolean, what: string, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const cleanup: Array<() => unknown> = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

// Collab servers (replicas) of one deployment: they relay documents to each
// other over Redis and store them in one database (here a variable).
function deployment({ shared }: { shared: boolean }) {
  const run = randomBytes(4).toString("hex");
  const database: { state: Uint8Array | null } = { state: null };
  // The size of the page as last stored, by any replica.
  const stored = () => database.state?.byteLength ?? 0;
  return Object.assign(replica, { stored });
  async function replica() {
    // Hocuspocus logs every refused message; the tests check the outcome.
    vi.spyOn(console, "error").mockImplementation(() => {});
    cleanup.push(() => vi.restoreAllMocks());
    const extension = new Redis({
      ...connection,
      prefix: `${prefix}:${run}`,
      disconnectDelay: 0,
      awaitInitialSyncTimeout: 300,
    });
    const collab = createCollabHooks({
      verifyToken: async () => ({
        user: { id: "u1", name: "dev", email: "dev@scribble.test" },
        expiresAt: Date.now() + 3_600_000,
      }),
      getDocumentAccess: async () => ({ role: "editor", projectId: PROJECT, deleted: false }),
      warn: () => {},
      maxDocumentBytes: LIMIT,
      sizes: new DocumentSizes({ remeasureMs: 0 }),
      ...(shared && {
        budget: redisBudgetStore(extension.pub, { prefix: `${prefix}:${run}:size:` }),
      }),
    });
    const server = new Server<CollabContext>({
      address: "127.0.0.1",
      port: 0,
      quiet: true,
      stopOnSignals: false,
      debounce: 50,
      maxDebounce: 200,
      extensions: [
        extension,
        new Database({
          fetch: async () => database.state,
          store: async ({ documentName, state, document }) => {
            collab.documentStored(document, documentName, state.byteLength);
            database.state = state;
          },
        }),
      ],
      onAuthenticate: collab.onAuthenticate,
      afterLoadDocument: collab.afterLoadDocument,
      beforeHandleMessage: collab.beforeHandleMessage,
      afterHandleMessage: collab.afterHandleMessage,
    });
    await server.listen();
    cleanup.push(() => server.destroy());

    // Holds what reaches this replica over Redis until released: a slow
    // relay, made to order.
    const deliver = (extension as unknown as Record<string, (...args: unknown[]) => unknown>)
      .handleIncomingMessage as (...args: unknown[]) => unknown;
    const held: unknown[][] = [];
    let holding = false;
    extension.sub.removeAllListeners("messageBuffer");
    extension.sub.on("messageBuffer", (...args: unknown[]) => {
      if (holding) held.push(args);
      else deliver(...args);
    });

    // Open while a client has it (unloaded when the last one leaves).
    const open = () => server.hocuspocus.documents.get(PAGE);
    const page = () => {
      const document = open();
      if (!document) throw new Error("the page is not open");
      return document;
    };
    return {
      url: `ws://127.0.0.1:${server.address.port}`,
      open,
      page,
      has: (key: string) => open()?.getMap("nodes").has(key) === true,
      size: () => Y.encodeStateAsUpdate(page()).byteLength,
      hold: () => {
        holding = true;
      },
      release: () => {
        holding = false;
        for (const args of held.splice(0)) deliver(...args);
      },
    };
  }
}

// A client of the page that starts over after a refusal, as useCollabDoc.
function client(url: string) {
  const refusals: CollabRefusal[] = [];
  let current: { doc: Y.Doc; synced: boolean; close: () => void } | null = null;
  const open = () => {
    const doc = new Y.Doc();
    const socket = new HocuspocusProviderWebsocket({ url, delay: 50, minDelay: 50 });
    const opened = { doc, synced: false, close: () => {} };
    const provider = new HocuspocusProvider({
      websocketProvider: socket,
      name: PAGE,
      document: doc,
      token: "t",
      onSynced: () => {
        opened.synced = true;
      },
      onClose: ({ event }) => {
        const refusal = collabRefusal(event.code);
        if (!refusal || current !== opened) return;
        refusals.push(refusal);
        setTimeout(() => {
          opened.close();
          open();
        }, 0);
      },
    });
    provider.attach();
    opened.close = () => {
      provider.destroy();
      socket.destroy();
      doc.destroy();
    };
    current = opened;
  };
  open();
  cleanup.push(() => current?.close());
  return {
    refusals,
    synced: () => current?.synced === true,
    nodes: () => (current as { doc: Y.Doc }).doc.getMap("nodes"),
  };
}

const sameState = (a: Y.Doc, b: Y.Doc) =>
  Buffer.from(Y.encodeStateVector(a)).equals(Buffer.from(Y.encodeStateVector(b)));

describe("two collab servers relaying a page over Redis", () => {
  // The audit's probe (round 3, R3-S1) over the network: each replica
  // accepts a change that fits its own copy before the other's arrives.
  async function race({ shared }: { shared: boolean }) {
    const replica = deployment({ shared });
    const [one, two] = [await replica(), await replica()];
    const [a, b] = [client(one.url), client(two.url)];
    await waitFor(() => a.synced() && b.synced(), "both clients synced");
    two.hold();
    a.nodes().set("a", "x".repeat(40 * 1024));
    await waitFor(() => one.has("a"), "A's change accepted");
    b.nodes().set("b", "y".repeat(40 * 1024));
    // Accepted on its copy, or refused by the budget (B starts over).
    await waitFor(() => two.has("b") || b.refusals.length > 0, "B's change handled");
    two.release();
    await waitFor(() => b.synced(), "B connected");
    await waitFor(
      () => one.has("a") && two.has("a") && sameState(one.page(), two.page()),
      "the replicas to converge",
    );
    return { one, two, b };
  }

  it("went past the limit when each replica checked only its own copy", async () => {
    const { one, two } = await race({ shared: false });
    expect(two.has("b")).toBe(true);
    expect(one.size()).toBeGreaterThan(LIMIT);
    expect(two.size()).toBeGreaterThan(LIMIT);
  });

  it("stays within the limit with the shared budget: the later change is refused", async () => {
    const { one, two, b } = await race({ shared: true });
    expect(b.refusals).toEqual(["document"]);
    expect(two.has("b")).toBe(false);
    expect(one.size()).toBeLessThanOrEqual(LIMIT);
    expect(two.size()).toBeLessThanOrEqual(LIMIT);
    // B started over from its replica's copy and edits on.
    await waitFor(() => b.nodes().has("a"), "B's page anew");
    b.nodes().set("small", 1);
    await waitFor(() => one.has("small"), "B's next change");
  });

  // Round 4 (R4-S1): A's change is stored before B's arrives, so its
  // reservation is gone; B's replica, which has not merged it, re-bases the
  // total on its own copy before asking again.
  it("keeps a stored change counted when the replica that has not merged it re-bases", async () => {
    const replica = deployment({ shared: true });
    const [one, two] = [await replica(), await replica()];
    const [a, b] = [client(one.url), client(two.url)];
    await waitFor(() => a.synced() && b.synced(), "both clients synced");
    two.hold();
    a.nodes().set("a", "x".repeat(40 * 1024));
    await waitFor(() => replica.stored() > 40 * 1024, "A's change stored");
    // The store's re-base reaches Redis.
    await new Promise((resolve) => setTimeout(resolve, 100));
    b.nodes().set("b", "y".repeat(40 * 1024));
    await waitFor(() => two.has("b") || b.refusals.length > 0, "B's change handled");
    two.release();
    await waitFor(() => b.synced(), "B connected");
    await waitFor(
      () => two.has("a") && sameState(one.page(), two.page()),
      "the replicas to converge",
    );
    expect(b.refusals).toEqual(["document"]);
    expect(two.has("b")).toBe(false);
    expect(one.size()).toBeLessThanOrEqual(LIMIT);
    expect(two.size()).toBeLessThanOrEqual(LIMIT);
  });

  it("shares the room a deletion makes once the page is stored", async () => {
    const replica = deployment({ shared: true });
    const [one, two] = [await replica(), await replica()];
    const [a, b] = [client(one.url), client(two.url)];
    await waitFor(() => a.synced() && b.synced(), "both clients synced");
    a.nodes().set("a", "x".repeat(40 * 1024));
    await waitFor(() => two.has("a"), "A's change relayed");
    a.nodes().delete("a");
    await waitFor(() => !two.has("a"), "A's deletion relayed");
    b.nodes().set("b", "y".repeat(40 * 1024));
    await waitFor(() => one.has("b"), "B's change accepted");
    expect(b.refusals).toEqual([]);
    expect(one.size()).toBeLessThanOrEqual(LIMIT);
  });
});
