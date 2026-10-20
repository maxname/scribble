// Pages stored before the latest page schema step are converted when the
// server loads them (shared/page-schema.ts, collab.ts afterLoadDocument):
// before any client syncs, stored afterwards like any change of the
// server's own, counted in the shared size budget.

import { Database } from "@hocuspocus/extension-database";
import { HocuspocusProvider, HocuspocusProviderWebsocket } from "@hocuspocus/provider";
import { Server } from "@hocuspocus/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { pageNodes } from "../shared/page-doc.ts";
import { MIGRATION_ORIGIN, PAGE_SCHEMA, pageSchema } from "../shared/page-schema.ts";
import { type CollabContext, createCollabHooks } from "./collab.ts";
import { type BudgetStore, memoryBudgetStore } from "./collab-budget.ts";
import { DocumentSizes } from "./document-size.ts";
import { nodesState } from "./page-doc.ts";

const ID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const PAGE = `page:${ID}`;
const PROJECT = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const user = { id: "u1", name: "dev", email: "dev@scribble.test" };

const FRAME = { id: "f", type: "frame", x: 0, y: 0, width: 400, height: 300, text: "Вход" };
const BLOCK = { id: "a", type: "rect", x: 16, y: 16, width: 96, height: 48, parent: "f" };
// A page as stored before schemas: its frame still has a type.
const LEGACY = nodesState([{ ...FRAME, frameType: "sequence" }, BLOCK], 0);

function hooks(budget?: BudgetStore) {
  const warn = vi.fn();
  const collab = createCollabHooks({
    verifyToken: async () => ({ user, expiresAt: Date.now() + 3_600_000 }),
    getDocumentAccess: async () => ({ role: "editor", projectId: PROJECT, deleted: false }),
    warn,
    sizes: new DocumentSizes({ remeasureMs: 0 }),
    ...(budget && { budget }),
  });
  return { ...collab, warn };
}

const load = (state: Uint8Array) => {
  const document = new Y.Doc();
  Y.applyUpdate(document, state);
  return document;
};

async function waitFor(predicate: () => boolean, what: string, timeoutMs = 3000) {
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

describe("afterLoadDocument: page conversion", () => {
  it("converts a page stored at an older schema, in one transaction of its own", async () => {
    const { afterLoadDocument } = hooks();
    const document = load(LEGACY);
    const origins: unknown[] = [];
    document.on("afterTransaction", (transaction: Y.Transaction) => {
      origins.push(transaction.origin);
    });
    await afterLoadDocument({ document, documentName: PAGE });
    expect(origins).toEqual([MIGRATION_ORIGIN]);
    expect(pageSchema(document)).toBe(PAGE_SCHEMA);
    expect(pageNodes(document)).toEqual([FRAME, BLOCK]);
  });

  it("leaves a page at the current schema, components and presence as they are", async () => {
    const { afterLoadDocument } = hooks();
    for (const [documentName, state] of [
      [PAGE, nodesState([FRAME, BLOCK])],
      [`component:${ID}`, LEGACY],
      [`project:${PROJECT}`, LEGACY],
    ] as const) {
      const document = load(state);
      const updates = vi.fn();
      document.on("update", updates);
      await afterLoadDocument({ document, documentName });
      expect(updates, documentName).not.toHaveBeenCalled();
    }
  });

  // No client's message reserved it: what the conversion added is owed to
  // the total the replicas share until a store re-bases it.
  it("adds what the conversion grew the page by to the shared size budget", async () => {
    const memory = memoryBudgetStore();
    const store = { reserve: vi.fn(memory.reserve), rebase: vi.fn(memory.rebase) };
    const { afterLoadDocument } = hooks(store);
    const document = load(LEGACY);
    const grown: number[] = [];
    document.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === MIGRATION_ORIGIN) grown.push(update.byteLength);
    });
    await afterLoadDocument({ document, documentName: PAGE });
    expect(grown).toHaveLength(1);
    await vi.waitFor(() => expect(store.reserve).toHaveBeenCalledOnce());
    expect(store.reserve.mock.calls[0]?.[1]).toMatchObject({
      bytes: 0,
      forced: { bytes: grown[0] },
    });
  });
});

describe("page conversion with the real server and provider", () => {
  async function serve(stored: Uint8Array | null) {
    vi.spyOn(console, "error").mockImplementation(() => {});
    cleanup.push(() => vi.restoreAllMocks());
    const collab = hooks();
    const states: Uint8Array[] = [];
    const instance = new Server<CollabContext>({
      address: "127.0.0.1",
      port: 0,
      quiet: true,
      stopOnSignals: false,
      debounce: 20,
      extensions: [
        new Database({
          fetch: async () => stored,
          store: async ({ state }) => {
            states.push(state);
          },
        }),
      ],
      onAuthenticate: collab.onAuthenticate,
      afterLoadDocument: collab.afterLoadDocument,
      beforeHandleMessage: collab.beforeHandleMessage,
      afterHandleMessage: collab.afterHandleMessage,
    });
    await instance.listen();
    cleanup.push(() => instance.destroy());
    return { url: `ws://127.0.0.1:${instance.address.port}`, states };
  }

  // What a client holds each time its copy changes, from the first sync on.
  function connect(url: string) {
    const doc = new Y.Doc();
    const seen: { schema: number; frameType: unknown }[] = [];
    doc.on("update", () => {
      seen.push({ schema: pageSchema(doc), frameType: pageNodes(doc)[0]?.frameType });
    });
    let synced = false;
    const socket = new HocuspocusProviderWebsocket({ url, delay: 50, minDelay: 50 });
    const provider = new HocuspocusProvider({
      websocketProvider: socket,
      name: PAGE,
      document: doc,
      token: "t",
      onSynced: () => {
        synced = true;
      },
    });
    provider.attach();
    cleanup.push(() => {
      provider.destroy();
      socket.destroy();
      doc.destroy();
    });
    return { doc, seen, synced: () => synced };
  }

  it("converts a stored page before the first client syncs, and stores it", async () => {
    const { url, states } = await serve(LEGACY);
    const client = connect(url);
    await waitFor(client.synced, "the client to sync");
    // The client never held the page unconverted.
    expect(client.seen.length).toBeGreaterThan(0);
    for (const held of client.seen) {
      expect(held).toEqual({ schema: PAGE_SCHEMA, frameType: undefined });
    }
    expect(pageNodes(client.doc)).toEqual([FRAME, BLOCK]);
    // Stored by the server on its own (nobody changed anything).
    await waitFor(() => states.length > 0, "the converted page to be stored");
    const stored = load(states.at(-1) as Uint8Array);
    expect(pageSchema(stored)).toBe(PAGE_SCHEMA);
    expect(pageNodes(stored)).toEqual([FRAME, BLOCK]);
  });

  it("stamps a new page with the current schema", async () => {
    const { url, states } = await serve(null);
    const client = connect(url);
    await waitFor(client.synced, "the client to sync");
    expect(pageSchema(client.doc)).toBe(PAGE_SCHEMA);
    await waitFor(() => states.length > 0, "the page to be stored");
    expect(pageSchema(load(states.at(-1) as Uint8Array))).toBe(PAGE_SCHEMA);
  });

  it("stores nothing on load for a page converted already", async () => {
    const { url, states } = await serve(nodesState([FRAME, BLOCK]));
    const client = connect(url);
    await waitFor(client.synced, "the client to sync");
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(states).toEqual([]);
    expect(pageNodes(client.doc)).toEqual([FRAME, BLOCK]);
  });
});
