// The size limits against a real in-memory Hocuspocus server and the real
// provider: a change too large to send, or one that would make the document
// too large, is refused; a client that keeps its copy would send it again
// on every reconnect, so the client starts over from the server's copy
// (src/collab/refusal.ts, as useCollabDoc does) and is not refused again.
// A change whose size cannot be checked for now (the shared budget does not
// answer) is not refused for good: the client keeps it and sends it again
// (src/collab/budget-retry.ts).

import { Database } from "@hocuspocus/extension-database";
import { HocuspocusProvider, HocuspocusProviderWebsocket } from "@hocuspocus/provider";
import { IncomingMessage, MessageReceiver, Server } from "@hocuspocus/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  BUDGET_UNAVAILABLE,
  DOCUMENT_TOO_LARGE,
  MESSAGE_TOO_BIG,
  UPDATE_TOO_LARGE,
} from "../shared/collab-limits.ts";
import { type BudgetRetry, budgetRetry } from "../src/collab/budget-retry.ts";
import { type CollabRefusal, collabRefusal } from "../src/collab/refusal.ts";
import { COLLAB_WEBSOCKET_OPTIONS, type CollabContext, createCollabHooks } from "./collab.ts";
import { BUDGET_RETRY_MS, type BudgetStore, memoryBudgetStore } from "./collab-budget.ts";
import { DocumentSizes, pendingBytes } from "./document-size.ts";

const PROJECT = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const PAGE = "page:3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const LIMIT = 64 * 1024;

function varUint(value: number): number[] {
  const bytes: number[] = [];
  let rest = value;
  while (rest > 0x7f) {
    bytes.push((rest & 0x7f) | 0x80);
    rest = Math.floor(rest / 128);
  }
  bytes.push(rest);
  return bytes;
}

// A Yjs update framed as the provider frames one (the page's name, message
// Sync, step Update) — what a client that crafts its own messages sends.
function updateMessage(update: Uint8Array): Uint8Array {
  const name = new TextEncoder().encode(PAGE);
  const head = [...varUint(name.length), ...name, 0, 2, ...varUint(update.length)];
  const message = new Uint8Array(head.length + update.length);
  message.set(head);
  message.set(update, head.length);
  return message;
}

// Changes of a client of which the server is sent only the later ones: each
// waits for the first (Yjs keeps them aside, pending, with no update event),
// which never comes.
function waitingChanges(count: number, size: number) {
  const other = new Y.Doc();
  const updates: Uint8Array[] = [];
  other.on("update", (update: Uint8Array) => updates.push(update));
  other.getMap("nodes").set("first", 1);
  for (let i = 0; i < count; i++) other.getMap("nodes").set(`later-${i}`, "w".repeat(size));
  return { first: updates[0] as Uint8Array, later: updates.slice(1) };
}

// Deletions in a text the server never got (every other character, each a
// range of its own): they wait for it.
function unknownDeletions(count: number): Uint8Array {
  const other = new Y.Doc();
  const text = other.getText("t");
  text.insert(0, "d".repeat(count * 2));
  let update: Uint8Array = new Uint8Array();
  other.on("update", (u: Uint8Array) => {
    update = u;
  });
  other.transact(() => {
    for (let i = 0; i < count; i++) text.delete(i, 1);
  });
  return update;
}

async function waitFor(predicate: () => boolean, what: string, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${what}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const cleanup: Array<() => unknown> = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) {
    await step();
  }
});

async function server({
  limits = {},
  websocketOptions,
  content = 0,
  page,
  budget,
  now,
}: {
  limits?: Pick<
    Parameters<typeof createCollabHooks>[0],
    "maxMessageBytes" | "maxDocumentBytes" | "maxPendingBytes"
  >;
  websocketOptions?: Record<string, unknown>;
  // A page that holds this much already.
  content?: number;
  // Or what it holds, made so.
  page?: (doc: Y.Doc) => void;
  // The size budget shared with other replicas (Redis in production).
  budget?: BudgetStore;
  now?: () => number;
}) {
  // Hocuspocus logs every refused message; the tests check the outcome.
  vi.spyOn(console, "error").mockImplementation(() => {});
  cleanup.push(() => vi.restoreAllMocks());
  const warnings: string[] = [];
  const collab = createCollabHooks({
    verifyToken: async () => ({
      user: { id: "u1", name: "dev", email: "dev@scribble.test" },
      expiresAt: Date.now() + 3_600_000,
    }),
    getDocumentAccess: async () => ({ role: "editor", projectId: PROJECT, deleted: false }),
    warn: (message) => warnings.push(message),
    // Measured again as soon as the estimate says full.
    sizes: new DocumentSizes({ remeasureMs: 0 }),
    ...limits,
    ...(budget && { budget }),
    ...(now && { now }),
  });
  // The page as stored (the document is unloaded when nobody has it open).
  let stored: Uint8Array | null = null;
  if (content > 0 || page) {
    const doc = new Y.Doc();
    if (content > 0) doc.getMap("nodes").set("old", "o".repeat(content));
    page?.(doc);
    stored = Y.encodeStateAsUpdate(doc);
  }
  // What the server holds after each message it handled: its copy of the
  // page as it would store it, changes waiting for missing ones included.
  const held: number[] = [];
  // How many times a client connected.
  let connections = 0;
  const instance = new Server<CollabContext>({
    address: "127.0.0.1",
    port: 0,
    quiet: true,
    stopOnSignals: false,
    websocketOptions,
    extensions: [
      new Database({
        fetch: async () => stored,
        store: async ({ state }) => {
          stored = state;
        },
      }),
    ],
    onConnect: async () => {
      connections++;
    },
    onAuthenticate: collab.onAuthenticate,
    afterLoadDocument: collab.afterLoadDocument,
    beforeHandleMessage: collab.beforeHandleMessage,
    afterHandleMessage: async (data) => {
      try {
        await collab.afterHandleMessage(data);
      } finally {
        held.push(Y.encodeStateAsUpdate(data.document).byteLength);
      }
    },
  });
  await instance.listen();
  cleanup.push(() => instance.destroy());
  const open = () => {
    const document = instance.hocuspocus.documents.get(PAGE);
    if (!document) throw new Error("the page is not open");
    return document;
  };
  // The server's page: the open document, else the stored one.
  const current = (): Y.Doc => {
    const document = instance.hocuspocus.documents.get(PAGE);
    if (document) return document;
    const doc = new Y.Doc();
    if (stored) Y.applyUpdate(doc, stored);
    return doc;
  };
  const nodes = () => current().getMap("nodes");
  // A change from another instance, applied as the Redis extension applies
  // what it receives.
  const fromRedis = async (update: Uint8Array) => {
    const message = new IncomingMessage(updateMessage(update));
    message.writeVarString(message.readVarString());
    await new MessageReceiver(message, { source: "redis" }).apply(open(), undefined, () => {});
  };
  return {
    url: `ws://127.0.0.1:${instance.address.port}`,
    nodes,
    text: () => current().getText("t").toString(),
    held,
    // What the open page holds now, and how much of it waits.
    holds: () => Y.encodeStateAsUpdate(open()).byteLength,
    waits: () => pendingBytes(open()),
    fromRedis,
    warnings,
    connections: () => connections,
  };
}

// A client of the page. `startOver`: what useCollabDoc does after a refusal
// — drop this copy (with the refused change) and open the page anew from
// the server's copy; else the provider keeps its copy and reconnects.
// `retry`: what useCollabDoc does when the server could not check a change's
// size — keep the copy and connect again by budgetRetry, after the delay
// given for each attempt. `owned`: the provider makes its own socket from
// the URL, as useCollabDoc has it (it then hears each close twice: as the
// socket's options and as its own).
function client(
  url: string,
  {
    startOver,
    retry,
    owned = false,
  }: { startOver: boolean; retry?: (attempt: number) => number; owned?: boolean },
) {
  const refusals: CollabRefusal[] = [];
  // The codes the socket closed with, and the attempts the retry planned.
  const closes: number[] = [];
  const attempts: number[] = [];
  let current: {
    doc: Y.Doc;
    socket: HocuspocusProviderWebsocket;
    provider: HocuspocusProvider;
    synced: boolean;
    heard: object | null;
    close: () => void;
  } | null = null;
  // How many times the page was opened (a refusal opens it anew a task later).
  let opens = 0;
  const open = () => {
    opens++;
    const doc = new Y.Doc();
    let again: BudgetRetry | undefined;
    const provider: HocuspocusProvider = new HocuspocusProvider({
      ...(owned
        ? { url }
        : { websocketProvider: new HocuspocusProviderWebsocket({ url, delay: 50, minDelay: 50 }) }),
      name: PAGE,
      document: doc,
      token: "t",
      onSynced: () => {
        opened.synced = true;
      },
      onDisconnect: ({ event }) => {
        again?.disconnected(event.code);
      },
      onUnsyncedChanges: ({ number }) => {
        if (number === 0) again?.saved();
      },
      onClose: ({ event }) => {
        const refusal = collabRefusal(event.code);
        // A close heard twice (its own socket) is one refusal.
        if (!refusal || current !== opened || opened.heard === event) return;
        opened.heard = event;
        refusals.push(refusal);
        if (startOver) {
          // After this event, as React's re-render runs the hook's cleanup.
          setTimeout(() => {
            opened.close();
            open();
          }, 0);
        }
      },
    });
    const socket = provider.configuration.websocketProvider;
    // Reconnects quickly (the retry library wants delay >= minDelay).
    socket.setConfiguration({ delay: 50, minDelay: 50 });
    socket.on("close", ({ event }: { event: { code: number } }) => {
      if (current === opened) closes.push(event.code);
    });
    const opened = {
      doc,
      socket,
      provider,
      synced: false,
      heard: null as object | null,
      close: () => {},
    };
    if (retry) {
      again = budgetRetry(socket, {
        delay: (attempt) => {
          attempts.push(attempt);
          return retry(attempt);
        },
      });
    }
    provider.attach();
    opened.close = () => {
      again?.stop();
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
    closes,
    attempts,
    // My changes the server has not acknowledged yet.
    unsynced: () => current?.provider.unsyncedChanges ?? 0,
    opens: () => opens,
    synced: () => current?.synced === true,
    nodes: () => (current as { doc: Y.Doc }).doc.getMap("nodes"),
    doc: () => (current as { doc: Y.Doc }).doc,
    // Sends an update of its own making over this client's connection.
    send: (update: Uint8Array) => current?.socket.send(updateMessage(update)),
  };
}

describe("collab size limits with the real provider", () => {
  it("refuses a change over the message limit; a client that starts over is not refused again", async () => {
    const { url, nodes } = await server({ limits: { maxMessageBytes: LIMIT } });
    const page = client(url, { startOver: true });
    await waitFor(page.synced, "the first sync");
    page.nodes().set("small", 1);
    await waitFor(() => nodes().has("small") === true, "the small change");

    page.nodes().set("big", "x".repeat(LIMIT + 1));
    await waitFor(() => page.refusals.length > 0, "the refusal");
    expect(page.refusals).toEqual(["update"]);
    // The page opened anew: the server's copy, without the refused change
    // (until then the refused copy is still the current one, synced).
    await waitFor(
      () => page.opens() > 1 && page.synced() && page.nodes().has("small"),
      "the page anew",
    );
    expect(page.nodes().has("big")).toBe(false);

    page.nodes().set("after", 1);
    await waitFor(() => nodes().has("after") === true, "a change after starting over");
    // Several reconnect delays later: refused once, never again.
    await pause(300);
    expect(page.refusals).toEqual(["update"]);
    expect(nodes().has("big")).toBe(false);
  });

  it("would refuse a client that keeps its copy on every reconnect", async () => {
    const { url, nodes } = await server({ limits: { maxMessageBytes: LIMIT } });
    const page = client(url, { startOver: false });
    await waitFor(page.synced, "the first sync");
    page.nodes().set("big", "x".repeat(LIMIT + 1));
    // Its sync step after each reconnect carries the refused change again.
    await waitFor(() => page.refusals.length >= 3, "repeated refusals");
    expect(nodes().has("big")).toBe(false);
  });

  it("lets the WebSocket server cut off a message over the limit, taken as the same refusal", async () => {
    expect(COLLAB_WEBSOCKET_OPTIONS.maxPayload).toBeGreaterThan(LIMIT);
    const { url, nodes } = await server({
      websocketOptions: { ...COLLAB_WEBSOCKET_OPTIONS, maxPayload: LIMIT },
    });
    const page = client(url, { startOver: true });
    await waitFor(page.synced, "the first sync");
    page.nodes().set("big", "x".repeat(LIMIT + 1));
    await waitFor(() => page.refusals.length > 0, "the refusal");
    expect(collabRefusal(MESSAGE_TOO_BIG)).toBe("update");
    expect(page.refusals).toEqual(["update"]);
    await waitFor(() => page.opens() > 1 && page.synced(), "the page anew");
    expect(nodes().has("big")).toBe(false);
  });

  it("keeps a full document from growing but lets deletions through, then room is made", async () => {
    const { url, nodes } = await server({
      limits: { maxDocumentBytes: LIMIT },
      content: LIMIT + 1024,
    });
    const page = client(url, { startOver: true });
    // A fresh client's handshake carries nothing new: it gets in.
    await waitFor(() => page.synced() && page.nodes().has("old"), "the first sync");

    page.nodes().set("more", "m");
    await waitFor(() => page.refusals.length > 0, "the refusal");
    expect(page.refusals).toEqual(["document"]);
    await waitFor(
      () => page.opens() > 1 && page.synced() && page.nodes().has("old"),
      "the page anew",
    );
    expect(page.nodes().has("more")).toBe(false);

    page.nodes().delete("old");
    await waitFor(() => nodes().has("old") === false, "the deletion");
    page.nodes().set("more", "m");
    await waitFor(() => nodes().get("more") === "m", "a change once there is room");
    expect(page.refusals).toEqual(["document"]);
  });

  // Round 3 follow-up: Yjs encodes a document larger after deletions that
  // split runs — a text's every other character deleted, about ten times
  // the deletion. Deletions passed unchecked.
  it("keeps deletions that split runs from growing the document past the limit", async () => {
    // A quarter of the limit, deleted every other character: twice over it.
    const characters = LIMIT / 4;
    const {
      url,
      held,
      text: serverText,
    } = await server({
      limits: { maxDocumentBytes: LIMIT },
      page: (doc) => doc.getText("t").insert(0, "d".repeat(characters)),
    });
    const page = client(url, { startOver: true });
    await waitFor(() => page.synced() && page.doc().getText("t").length > 0, "the first sync");

    const text = page.doc().getText("t");
    page.doc().transact(() => {
      for (let i = 0; i < characters / 2; i++) text.delete(i, 1);
    });
    await waitFor(
      () => page.refusals.length > 0 || serverText().length < characters,
      "the deletion handled",
    );
    expect(Math.max(...held)).toBeLessThanOrEqual(LIMIT);
    expect(page.refusals).toEqual(["document"]);
    expect(serverText().length).toBe(characters);
    // Started over: the server's text, whole.
    await waitFor(
      () => page.synced() && page.doc().getText("t").length === characters,
      "the page anew",
    );
  });

  it("lets ordinary deletions through on a full page, also where they split runs", async () => {
    const { url, nodes, held } = await server({
      limits: { maxDocumentBytes: LIMIT },
      page: (doc) => {
        const order = doc.getArray<string>("order");
        const elements = doc.getMap<Y.Map<unknown>>("nodes");
        for (let i = 0; i < 60; i++) {
          const node = new Y.Map<unknown>();
          for (let f = 0; f < 20; f++) node.set(`field${f}`, `value ${f} `.repeat(6));
          elements.set(`n${i}`, node);
        }
        order.push(Array.from({ length: 60 }, (_, i) => `n${i}`));
      },
    });
    const page = client(url, { startOver: true });
    await waitFor(() => page.synced() && page.nodes().has("n30"), "the first sync");
    // Over the limit: nothing more fits.
    expect(held.length === 0 || Math.max(...held) > LIMIT).toBe(true);
    page.nodes().set("more", "m");
    await waitFor(() => page.refusals.length > 0, "the refusal");
    await waitFor(
      () => page.opens() > 1 && page.synced() && page.nodes().has("n30"),
      "the page anew",
    );

    // Elements deleted from the middle of the z-order (its run split).
    page.doc().transact(() => {
      for (const i of [30, 31, 45]) page.nodes().delete(`n${i}`);
      page.doc().getArray("order").delete(45, 1);
      page.doc().getArray("order").delete(30, 2);
    });
    await waitFor(() => !nodes().has("n30"), "the deletion");
    expect(page.refusals).toEqual(["document"]);
  });

  it("refuses with the codes the client knows", () => {
    expect(collabRefusal(UPDATE_TOO_LARGE.code)).toBe("update");
    expect(collabRefusal(DOCUMENT_TOO_LARGE.code)).toBe("document");
    expect(collabRefusal(4401)).toBeNull();
    expect(collabRefusal(1000)).toBeNull();
  });
});

// Yjs keeps an update whose causal dependencies are missing aside (pending)
// without an update event; the server counts it, bounds it and drops it.
describe("changes that wait for missing ones, with the real provider", () => {
  it("cannot grow the server's copy past the document limit, a message at a time", async () => {
    const { url, nodes, held, holds } = await server({ limits: { maxDocumentBytes: LIMIT } });
    const editor = client(url, { startOver: true });
    const crafted = client(url, { startOver: false });
    await waitFor(() => editor.synced() && crafted.synced(), "the first sync");

    // Each well under the limit, together twice over it.
    const { later } = waitingChanges(8, LIMIT / 4);
    for (const update of later) crafted.send(update);
    // An ordinary change after them: handled once they are.
    crafted.nodes().set("done", 1);
    await waitFor(() => nodes().has("done"), "the crafted messages handled");

    expect(held.length).toBeGreaterThan(0);
    expect(Math.max(...held)).toBeLessThanOrEqual(LIMIT);
    expect(holds()).toBeLessThanOrEqual(LIMIT);
    expect(nodes().has("later-0")).toBe(false);

    // Ordinary editing goes on.
    editor.nodes().set("after", "a".repeat(LIMIT / 4));
    await waitFor(() => nodes().has("after"), "an ordinary change");
    expect(editor.refusals).toEqual([]);
  });

  it("closes a connection whose changes wait past their own bound and drops them", async () => {
    const { url, nodes, waits, holds } = await server({ limits: { maxPendingBytes: LIMIT / 2 } });
    const editor = client(url, { startOver: true });
    const crafted = client(url, { startOver: true });
    await waitFor(() => editor.synced() && crafted.synced(), "the first sync");

    for (const update of waitingChanges(4, LIMIT / 4).later) crafted.send(update);
    await waitFor(() => crafted.refusals.length > 0, "the refusal");
    expect(crafted.refusals).toEqual(["document"]);
    expect(waits()).toBe(0);
    expect(holds()).toBeLessThan(LIMIT / 4);

    editor.nodes().set("after", 1);
    await waitFor(() => nodes().has("after"), "an ordinary change");
    expect(editor.refusals).toEqual([]);
  });

  it("keeps deletions of what it does not have from piling up in a full document", async () => {
    const { url, waits, holds } = await server({
      limits: { maxDocumentBytes: LIMIT },
      content: LIMIT + 1024,
    });
    const crafted = client(url, { startOver: true });
    // Keeps the page open on the server while the refused client starts
    // over (with no connection left the server unloads it).
    const observer = client(url, { startOver: true });
    await waitFor(
      () => crafted.synced() && crafted.nodes().has("old") && observer.synced(),
      "the first sync",
    );
    const full = holds();

    for (let i = 0; i < 4; i++) crafted.send(unknownDeletions(4000));
    await waitFor(() => crafted.refusals.length > 0, "the refusal");
    expect(crafted.refusals).toEqual(["document"]);
    expect(waits()).toBe(0);
    expect(holds()).toBeLessThanOrEqual(full);
  });

  it("lets a change that overtook the one it builds on wait for it", async () => {
    const { url, nodes, waits } = await server({ limits: { maxDocumentBytes: LIMIT } });
    const page = client(url, { startOver: true });
    await waitFor(page.synced, "the first sync");

    const { first, later } = waitingChanges(1, 1000);
    page.send(later[0] as Uint8Array);
    await waitFor(() => waits() > 1000, "the change waiting");
    page.send(first);
    await waitFor(() => nodes().has("later-0"), "both changes applied");
    expect(waits()).toBe(0);
    expect(page.refusals).toEqual([]);
  });

  it("drops what waits past its bound when another instance (Redis) sent it, closing nobody", async () => {
    const { url, nodes, waits, fromRedis, warnings } = await server({
      limits: { maxPendingBytes: LIMIT / 2 },
    });
    const editor = client(url, { startOver: true });
    await waitFor(editor.synced, "the first sync");

    for (const update of waitingChanges(4, LIMIT / 4).later) {
      await fromRedis(update);
      expect(waits()).toBeLessThanOrEqual(LIMIT / 2);
    }
    expect(warnings).toContainEqual(expect.stringContaining("waiting"));

    editor.nodes().set("after", 1);
    await waitFor(() => nodes().has("after"), "an ordinary change");
    expect(editor.refusals).toEqual([]);
  });
});

// While the size total the replicas share (Redis) does not answer, a replica
// that may accept no growth without it — here one started during the
// outage, which never reached it — cannot tell whether a growing change
// fits. It refuses it for now (BUDGET_UNAVAILABLE), not as too large: the
// client keeps its copy with the change and connects again, later each time
// (budget-retry.ts, as useCollabDoc does); its sync sends the change again,
// taken once the total answers. Changes past the limit still make it start
// over.
describe("the shared size budget unavailable, with the real provider", () => {
  // A budget store that fails while `down` is set.
  function outage() {
    const inner = memoryBudgetStore();
    const state = { down: true };
    const fail = () => Promise.reject(new Error("redis is down"));
    const store: BudgetStore = {
      reserve: (name, reservation) => (state.down ? fail() : inner.reserve(name, reservation)),
      rebase: (name, bytes, stateVector) =>
        state.down ? fail() : inner.rebase(name, bytes, stateVector),
      ping: () => (state.down ? fail() : Promise.resolve()),
    };
    return { inner, store, state };
  }

  it.each([
    ["a socket of its own making", true],
    ["a socket it is given", false],
  ])(
    "keeps a change it could not check and saves it once the budget answers, without starting over (%s)",
    async (_, owned) => {
      const { store, state } = outage();
      // The hooks' clock: moved on to when the replica asks the budget again.
      const clock = { offset: 0 };
      const { url, nodes, connections } = await server({
        limits: { maxDocumentBytes: LIMIT },
        budget: store,
        now: () => Date.now() + clock.offset,
        content: 1024,
      });
      // The first attempt a while later: the socket stays down until then.
      const page = client(url, {
        startOver: true,
        retry: (attempt) => (attempt === 0 ? 400 : 50),
        owned,
      });
      await waitFor(() => page.synced() && page.nodes().has("old"), "the first sync");

      // A deletion passes, whatever the budget.
      page.nodes().delete("old");
      await waitFor(() => !nodes().has("old"), "the deletion");
      await waitFor(() => page.unsynced() === 0, "the deletion saved");

      const value = "x".repeat(4096);
      page.nodes().set("a", value);
      await waitFor(() => page.closes.length > 0, "the change refused");
      expect(page.closes).toEqual([BUDGET_UNAVAILABLE.code]);
      // Not the provider's own reconnect (50 ms here): the retry's, later.
      await pause(200);
      expect(connections()).toBe(1);
      await waitFor(() => page.closes.length >= 3, "the change refused on every attempt");
      expect(page.attempts.slice(0, 3)).toEqual([0, 1, 2]);
      expect(new Set(page.closes)).toEqual(new Set([BUDGET_UNAVAILABLE.code]));
      expect(nodes().has("a")).toBe(false);
      // Kept: the same copy, the change waiting to be saved.
      expect(page.refusals).toEqual([]);
      expect(page.opens()).toBe(1);
      expect(page.nodes().get("a")).toBe(value);
      expect(page.unsynced()).toBeGreaterThan(0);

      // The budget answers again (asked once the replica's retry period is
      // over): the next attempt's sync brings the change in.
      state.down = false;
      clock.offset += BUDGET_RETRY_MS;
      await waitFor(() => nodes().get("a") === value, "the change saved");
      await waitFor(() => page.unsynced() === 0, "everything acknowledged");
      expect(page.refusals).toEqual([]);
      expect(page.opens()).toBe(1);
      // Edited on, as usual.
      page.nodes().set("b", 1);
      await waitFor(() => nodes().get("b") === 1, "the next change");
    },
  );

  it("still starts over after a change past the limit as the replicas merge the page", async () => {
    const { inner, store, state } = outage();
    state.down = false;
    const { url, nodes } = await server({ limits: { maxDocumentBytes: LIMIT }, budget: store });
    // Another replica's changes take nearly all of the page's total.
    await inner.reserve(PAGE, {
      bytes: LIMIT - 2048,
      clocks: new Map([[424_242, 1]]),
      base: 0,
      limit: LIMIT,
      id: "elsewhere",
    });
    const page = client(url, { startOver: true, retry: () => 50, owned: true });
    await waitFor(page.synced, "the first sync");
    page.nodes().set("a", "x".repeat(4096));
    await waitFor(() => page.refusals.length > 0, "the refusal");
    expect(page.refusals).toEqual(["document"]);
    expect(page.attempts).toEqual([]);
    await waitFor(() => page.opens() > 1 && page.synced(), "the page anew");
    expect(page.nodes().has("a")).toBe(false);
    expect(nodes().has("a")).toBe(false);
  });
});
