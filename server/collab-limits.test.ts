// The size limits against a real in-memory Hocuspocus server and the real
// provider: a change too large to send, or one that would make the document
// too large, is refused; a client that keeps its copy would send it again
// on every reconnect, so the client starts over from the server's copy
// (src/collab/refusal.ts, as useCollabDoc does) and is not refused again.

import { Database } from "@hocuspocus/extension-database";
import { HocuspocusProvider, HocuspocusProviderWebsocket } from "@hocuspocus/provider";
import { Server } from "@hocuspocus/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { DOCUMENT_TOO_LARGE, MESSAGE_TOO_BIG, UPDATE_TOO_LARGE } from "../shared/collab-limits.ts";
import { type CollabRefusal, collabRefusal } from "../src/collab/refusal.ts";
import { COLLAB_WEBSOCKET_OPTIONS, type CollabContext, createCollabHooks } from "./collab.ts";
import { DocumentSizes } from "./document-size.ts";

const PROJECT = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const PAGE = "page:3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const LIMIT = 64 * 1024;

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
}: {
  limits?: Pick<Parameters<typeof createCollabHooks>[0], "maxMessageBytes" | "maxDocumentBytes">;
  websocketOptions?: Record<string, unknown>;
  // A page that holds this much already.
  content?: number;
}) {
  // Hocuspocus logs every refused message; the tests check the outcome.
  vi.spyOn(console, "error").mockImplementation(() => {});
  cleanup.push(() => vi.restoreAllMocks());
  const collab = createCollabHooks({
    verifyToken: async () => ({
      user: { id: "u1", name: "dev", email: "dev@scribble.test" },
      expiresAt: Date.now() + 3_600_000,
    }),
    getDocumentAccess: async () => ({ role: "editor", projectId: PROJECT, deleted: false }),
    warn: () => {},
    // Measured again as soon as the estimate says full.
    sizes: new DocumentSizes({ remeasureMs: 0 }),
    ...limits,
  });
  // The page as stored (the document is unloaded when nobody has it open).
  let stored: Uint8Array | null = null;
  if (content > 0) {
    const doc = new Y.Doc();
    doc.getMap("nodes").set("old", "o".repeat(content));
    stored = Y.encodeStateAsUpdate(doc);
  }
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
    onAuthenticate: collab.onAuthenticate,
    beforeHandleMessage: collab.beforeHandleMessage,
  });
  await instance.listen();
  cleanup.push(() => instance.destroy());
  // The server's page: the open document, else the stored one.
  const nodes = () => {
    const open = instance.hocuspocus.documents.get(PAGE);
    if (open) return open.getMap("nodes");
    const doc = new Y.Doc();
    if (stored) Y.applyUpdate(doc, stored);
    return doc.getMap("nodes");
  };
  return { url: `ws://127.0.0.1:${instance.address.port}`, nodes };
}

// A client of the page. `startOver`: what useCollabDoc does after a refusal
// — drop this copy (with the refused change) and open the page anew from
// the server's copy; else the provider keeps its copy and reconnects.
function client(url: string, { startOver }: { startOver: boolean }) {
  const refusals: CollabRefusal[] = [];
  let current: { doc: Y.Doc; synced: boolean; close: () => void } | null = null;
  // How many times the page was opened (a refusal opens it anew a task later).
  let opens = 0;
  const open = () => {
    opens++;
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
        if (startOver) {
          // After this event, as React's re-render runs the hook's cleanup.
          setTimeout(() => {
            opened.close();
            open();
          }, 0);
        }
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
    opens: () => opens,
    synced: () => current?.synced === true,
    nodes: () => (current as { doc: Y.Doc }).doc.getMap("nodes"),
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

  it("refuses with the codes the client knows", () => {
    expect(collabRefusal(UPDATE_TOO_LARGE.code)).toBe("update");
    expect(collabRefusal(DOCUMENT_TOO_LARGE.code)).toBe("document");
    expect(collabRefusal(4401)).toBeNull();
    expect(collabRefusal(1000)).toBeNull();
  });
});
