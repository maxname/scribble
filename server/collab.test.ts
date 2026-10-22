import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { DOCUMENT_TOO_LARGE, UPDATE_TOO_LARGE } from "../shared/collab-limits.ts";
import { collabRefusal } from "../src/collab/refusal.ts";
import type { AuthUser, VerifiedToken } from "./auth.ts";
import {
  ACCESS_CHANGED,
  ACCESS_STALE_MS,
  ACCESS_UNVERIFIED,
  type CollabContext,
  closeDocumentSockets,
  closeExpiredSessions,
  createCollabHooks,
  recheckAccess,
  startSessionSweep,
  TOKEN_EXPIRED,
} from "./collab.ts";
import type { DocumentAccess } from "./db/access.ts";
import { DocumentSizes, pendingBytes } from "./document-size.ts";
import type { DocumentRef } from "./documents.ts";
import type { Role } from "./permissions.ts";

const ID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const PROJECT = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const user: AuthUser = { id: "u1", name: "dev", email: "dev@scribble.test" };
// The token's expiry and the hooks' clock (ms).
const EXPIRES = 1_000_000;
const GRACE = 30_000;

function hooks(
  access: DocumentAccess | null,
  tokenValid = true,
  verified: VerifiedToken = { user, expiresAt: EXPIRES },
  limits: Pick<
    Parameters<typeof createCollabHooks>[0],
    "maxMessageBytes" | "maxDocumentBytes" | "maxPendingBytes" | "warnDocumentBytes" | "sizes"
  > = {},
) {
  const getDocumentAccess = vi.fn(async () => access);
  const warn = vi.fn();
  const clock = { now: EXPIRES - 60_000 };
  const collab = createCollabHooks({
    verifyToken: async () => {
      if (!tokenValid) {
        throw new Error("signature verification failed");
      }
      return verified;
    },
    getDocumentAccess,
    warn,
    now: () => clock.now,
    graceMs: GRACE,
    ...limits,
  });
  return { ...collab, getDocumentAccess, warn, clock };
}

const socket = () => ({ close: vi.fn() });

function authData(documentName = `page:${ID}`) {
  return { token: "t", documentName, connectionConfig: { readOnly: false } };
}

describe("onAuthenticate", () => {
  it("gives editors and owners a writable connection and fills the context", async () => {
    for (const role of ["owner", "editor"] as const) {
      const { onAuthenticate } = hooks({ role, projectId: PROJECT, deleted: false });
      const data = authData();
      await expect(onAuthenticate(data)).resolves.toEqual({
        user,
        role,
        projectId: PROJECT,
        // The access was confirmed now (the hooks' clock).
        session: { expiresAt: EXPIRES, checkedAt: EXPIRES - 60_000 },
      });
      expect(data.connectionConfig.readOnly).toBe(false);
    }
  });

  it("turns everyone away while the access cannot be looked up, to try again", async () => {
    const { onAuthenticate, getDocumentAccess, warn } = hooks({
      role: "owner",
      projectId: PROJECT,
      deleted: false,
    });
    getDocumentAccess.mockRejectedValue(new Error("connection refused"));
    await expect(onAuthenticate(authData())).rejects.toMatchObject(ACCESS_UNVERIFIED);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("connection refused"));
  });

  it("makes viewers read-only", async () => {
    const { onAuthenticate } = hooks({ role: "viewer", projectId: PROJECT, deleted: false });
    const data = authData();
    await onAuthenticate(data);
    expect(data.connectionConfig.readOnly).toBe(true);
  });

  it("makes a soft-deleted component read-only even for its owner", async () => {
    const { onAuthenticate } = hooks({ role: "owner", projectId: PROJECT, deleted: true });
    const data = authData(`component:${ID}`);
    await onAuthenticate(data);
    expect(data.connectionConfig.readOnly).toBe(true);
  });

  it("looks up access for the parsed document", async () => {
    const { onAuthenticate, getDocumentAccess } = hooks({
      role: "owner",
      projectId: PROJECT,
      deleted: false,
    });
    await onAuthenticate(authData(`component:${ID}`));
    expect(getDocumentAccess).toHaveBeenCalledWith({ kind: "component", id: ID }, user.id);
  });

  it("rejects invalid tokens without touching the database", async () => {
    const { onAuthenticate, getDocumentAccess, warn } = hooks(
      { role: "owner", projectId: PROJECT, deleted: false },
      false,
    );
    await expect(onAuthenticate(authData())).rejects.toThrow("forbidden");
    expect(getDocumentAccess).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("signature verification failed"));
  });

  it.each(["shared-note", `page:${ID.toUpperCase()}`, `projects:${ID}`])(
    "rejects unknown document name %j",
    async (name) => {
      const { onAuthenticate, getDocumentAccess } = hooks({
        role: "owner",
        projectId: PROJECT,
        deleted: false,
      });
      await expect(onAuthenticate(authData(name))).rejects.toThrow("forbidden");
      expect(getDocumentAccess).not.toHaveBeenCalled();
    },
  );

  it("rejects non-members and missing documents the same way", async () => {
    const { onAuthenticate } = hooks(null);
    await expect(onAuthenticate(authData())).rejects.toThrow("forbidden");
  });

  it("opens the project presence document read-only, even for owners", async () => {
    const { onAuthenticate } = hooks({ role: "owner", projectId: PROJECT, deleted: false });
    const data = authData(`project:${PROJECT}`);
    await onAuthenticate(data);
    expect(data.connectionConfig.readOnly).toBe(true);
  });
});

describe("onTokenSync", () => {
  const sync = (token = "t") => {
    const webSocket = socket();
    const context: CollabContext = {
      user,
      role: "editor",
      projectId: PROJECT,
      // Authenticated a minute ago.
      session: { expiresAt: EXPIRES - 1000, checkedAt: EXPIRES - 120_000 },
    };
    return { token, documentName: `page:${ID}`, context, connection: { webSocket } };
  };

  it("keeps the connection while the role is unchanged and extends the session", async () => {
    const { onTokenSync, clock } = hooks({ role: "editor", projectId: PROJECT, deleted: false });
    const data = sync();
    const session = data.context.session;
    await expect(onTokenSync(data)).resolves.toBeUndefined();
    // The same object: Hocuspocus keeps copies of the context that share it.
    expect(data.context.session).toBe(session);
    expect(session).toEqual({ expiresAt: EXPIRES, checkedAt: clock.now });
    expect(data.connection.webSocket.close).not.toHaveBeenCalled();
  });

  it("keeps a connection whose access it cannot look up while it was confirmed lately", async () => {
    const { onTokenSync, getDocumentAccess, clock } = hooks({
      role: "editor",
      projectId: PROJECT,
      deleted: false,
    });
    getDocumentAccess.mockRejectedValue(new Error("connection refused"));
    const data = sync();
    clock.now = data.context.session.checkedAt + ACCESS_STALE_MS - 1;
    await expect(onTokenSync(data)).resolves.toBeUndefined();
    // The token is good: the session goes on; the access is not confirmed.
    expect(data.context.session).toEqual({ expiresAt: EXPIRES, checkedAt: EXPIRES - 120_000 });
    expect(data.connection.webSocket.close).not.toHaveBeenCalled();
  });

  it("closes it to authenticate again once its access was not confirmed for too long", async () => {
    const { onTokenSync, getDocumentAccess, clock } = hooks({
      role: "editor",
      projectId: PROJECT,
      deleted: false,
    });
    getDocumentAccess.mockRejectedValue(new Error("connection refused"));
    const data = sync();
    clock.now = data.context.session.checkedAt + ACCESS_STALE_MS;
    await expect(onTokenSync(data)).rejects.toMatchObject(ACCESS_UNVERIFIED);
    expect(data.connection.webSocket.close).toHaveBeenCalledWith(
      ACCESS_UNVERIFIED.code,
      ACCESS_UNVERIFIED.reason,
    );
    expect(data.context.session.expiresAt).toBe(EXPIRES - 1000);
  });

  it("closes the socket when the role changed, so the client reconnects with its new role", async () => {
    const { onTokenSync } = hooks({ role: "viewer", projectId: PROJECT, deleted: false });
    const data = sync();
    await expect(onTokenSync(data)).rejects.toThrow("role changed");
    expect(data.connection.webSocket.close).toHaveBeenCalledWith(
      ACCESS_CHANGED.code,
      ACCESS_CHANGED.reason,
    );
    expect(data.context.session.expiresAt).toBe(EXPIRES - 1000);
  });

  it("closes the socket when access is gone", async () => {
    const { onTokenSync } = hooks(null);
    const data = sync();
    await expect(onTokenSync(data)).rejects.toThrow("forbidden");
    expect(data.connection.webSocket.close).toHaveBeenCalledWith(
      ACCESS_CHANGED.code,
      ACCESS_CHANGED.reason,
    );
  });

  it("closes the socket when the new token is invalid", async () => {
    const { onTokenSync } = hooks({ role: "editor", projectId: PROJECT, deleted: false }, false);
    const data = sync();
    await expect(onTokenSync(data)).rejects.toThrow("forbidden");
    expect(data.connection.webSocket.close).toHaveBeenCalledWith(
      TOKEN_EXPIRED.code,
      TOKEN_EXPIRED.reason,
    );
    expect(data.context.session.expiresAt).toBe(EXPIRES - 1000);
  });

  it("does not let another user's token renew the session", async () => {
    const other = { user: { ...user, id: "u2" }, expiresAt: EXPIRES + 3_600_000 };
    const { onTokenSync } = hooks(
      { role: "editor", projectId: PROJECT, deleted: false },
      true,
      other,
    );
    const data = sync();
    await expect(onTokenSync(data)).rejects.toThrow("forbidden");
    expect(data.context.session.expiresAt).toBe(EXPIRES - 1000);
    expect(data.connection.webSocket.close).toHaveBeenCalled();
  });
});

// Messages as the provider frames them: the document's name, the message
// type, then (sync) the sync step and the Yjs update.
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
function frame(type: number, ...parts: (number | Uint8Array)[]): Uint8Array {
  const name = new TextEncoder().encode(`page:${ID}`);
  const bytes = [...varUint(name.length), ...name, ...varUint(type)];
  for (const part of parts) {
    if (typeof part === "number") bytes.push(...varUint(part));
    else bytes.push(...varUint(part.length), ...part);
  }
  return new Uint8Array(bytes);
}
// Sync step 2 (1) or an update (2), as message type Sync (0) or SyncReply (4).
const syncMessage = (update: Uint8Array, step = 2, type = 0) => frame(type, step, update);
const awarenessMessage = (bytes: Uint8Array) => frame(1, bytes);
// The update a change to a copy of the document makes.
function updateOf(doc: Y.Doc, change: (nodes: Y.Map<unknown>) => void): Uint8Array {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  const before = Y.encodeStateVector(copy);
  change(copy.getMap("nodes"));
  return Y.encodeStateAsUpdate(copy, before);
}
// Changes of another client of which the document gets only the later one:
// Yjs keeps it aside (pending) until the first comes, which it never does.
function waiting(size: number): Uint8Array {
  const other = new Y.Doc();
  const updates: Uint8Array[] = [];
  other.on("update", (update: Uint8Array) => updates.push(update));
  other.getMap("nodes").set("first", 1);
  other.getMap("nodes").set("later", "w".repeat(size));
  return updates[1] as Uint8Array;
}
// Deletions in another client's text the document never got: they wait too.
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

describe("beforeHandleMessage", () => {
  const message = (expiresAt = EXPIRES) => ({
    documentName: `page:${ID}`,
    context: { user, role: "editor", projectId: PROJECT, session: { expiresAt } } as CollabContext,
    connection: { webSocket: socket(), readOnly: false },
    document: new Y.Doc(),
    update: syncMessage(new Uint8Array([0, 0])),
  });

  it("lets messages through until the token expires, plus the grace period", async () => {
    const { beforeHandleMessage, clock } = hooks(null);
    const data = message();
    await expect(beforeHandleMessage(data)).resolves.toBeUndefined();
    clock.now = EXPIRES + GRACE;
    await expect(beforeHandleMessage(data)).resolves.toBeUndefined();
    expect(data.connection.webSocket.close).not.toHaveBeenCalled();
  });

  it("refuses a message after that and closes the socket so the client reconnects", async () => {
    const { beforeHandleMessage, clock, warn } = hooks(null);
    const data = message();
    clock.now = EXPIRES + GRACE + 1;
    await expect(beforeHandleMessage(data)).rejects.toMatchObject({
      code: TOKEN_EXPIRED.code,
      reason: TOKEN_EXPIRED.reason,
    });
    expect(data.connection.webSocket.close).toHaveBeenCalledWith(
      TOKEN_EXPIRED.code,
      TOKEN_EXPIRED.reason,
    );
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("expired"));
  });

  it("refuses connections without a session", async () => {
    const { beforeHandleMessage } = hooks(null);
    const data = { ...message(), context: { user, role: "editor", projectId: PROJECT } };
    type Data = Parameters<typeof beforeHandleMessage>[0];
    await expect(beforeHandleMessage(data as unknown as Data)).rejects.toThrow("token expired");
    expect(data.connection.webSocket.close).toHaveBeenCalled();
  });
});

describe("beforeHandleMessage size limits", () => {
  const limits = { maxMessageBytes: 1000, maxDocumentBytes: 5000 };
  function setup(content = 0, sizes?: DocumentSizes) {
    const collab = hooks(null, true, undefined, { ...limits, sizes });
    const document = new Y.Doc();
    if (content > 0) document.getMap("nodes").set("old", "x".repeat(content));
    const data = (update: Uint8Array, readOnly = false) => ({
      documentName: `page:${ID}`,
      context: {
        user,
        role: "editor",
        projectId: PROJECT,
        session: { expiresAt: EXPIRES },
      } as CollabContext,
      connection: { webSocket: socket(), readOnly },
      document,
      update,
    });
    return { ...collab, document, data };
  }

  it("refuses a message over the limit and closes the socket with its own code", async () => {
    const { beforeHandleMessage, document, data, warn } = setup();
    const ok = data(syncMessage(updateOf(document, (nodes) => nodes.set("a", "x".repeat(900)))));
    await expect(beforeHandleMessage(ok)).resolves.toBeUndefined();

    const big = data(syncMessage(updateOf(document, (nodes) => nodes.set("a", "x".repeat(1000)))));
    await expect(beforeHandleMessage(big)).rejects.toMatchObject(UPDATE_TOO_LARGE);
    expect(big.connection.webSocket.close).toHaveBeenCalledWith(
      UPDATE_TOO_LARGE.code,
      UPDATE_TOO_LARGE.reason,
    );
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("message"));
  });

  it("refuses a change that would grow the document past its limit, whatever the sync step", async () => {
    const { beforeHandleMessage, document, data } = setup(4300);
    const update = updateOf(document, (nodes) => nodes.set("b", "y".repeat(800)));
    for (const message of [
      syncMessage(update),
      syncMessage(update, 1),
      syncMessage(update, 2, 4),
    ]) {
      const refused = data(message);
      await expect(beforeHandleMessage(refused)).rejects.toMatchObject(DOCUMENT_TOO_LARGE);
      expect(refused.connection.webSocket.close).toHaveBeenCalledWith(
        DOCUMENT_TOO_LARGE.code,
        DOCUMENT_TOO_LARGE.reason,
      );
    }
    const small = updateOf(document, (nodes) => nodes.set("b", "y".repeat(100)));
    await expect(beforeHandleMessage(data(syncMessage(small)))).resolves.toBeUndefined();
  });

  it("lets deletions, a fresh client's handshake and presence through a full document", async () => {
    const { beforeHandleMessage, document, data } = setup(6000);
    const deletion = updateOf(document, (nodes) => nodes.delete("old"));
    await expect(beforeHandleMessage(data(syncMessage(deletion)))).resolves.toBeUndefined();
    const empty = Y.encodeStateAsUpdate(new Y.Doc());
    await expect(beforeHandleMessage(data(syncMessage(empty, 1)))).resolves.toBeUndefined();
    const stateVector = Y.encodeStateVector(new Y.Doc());
    await expect(beforeHandleMessage(data(syncMessage(stateVector, 0)))).resolves.toBeUndefined();
    await expect(
      beforeHandleMessage(data(awarenessMessage(new Uint8Array(900)))),
    ).resolves.toBeUndefined();

    const growth = updateOf(document, (nodes) => nodes.set("b", "y"));
    await expect(beforeHandleMessage(data(syncMessage(growth)))).rejects.toMatchObject(
      DOCUMENT_TOO_LARGE,
    );
  });

  it("leaves read-only connections to Hocuspocus, which drops their changes", async () => {
    const { beforeHandleMessage, document, data } = setup(4300);
    const update = updateOf(document, (nodes) => nodes.set("b", "y".repeat(800)));
    await expect(beforeHandleMessage(data(syncMessage(update), true))).resolves.toBeUndefined();
  });

  it("measures the document again before refusing, when deletions may have made room", async () => {
    const clock = { now: 0 };
    const sizes = new DocumentSizes({ now: () => clock.now, remeasureMs: 1000 });
    const { beforeHandleMessage, document, data } = setup(4300, sizes);
    expect(sizes.estimate(document)).toBeGreaterThan(4300);
    document.getMap("nodes").delete("old");
    const update = updateOf(document, (nodes) => nodes.set("b", "y".repeat(800)));
    // Measured a moment ago: the estimate stands.
    await expect(beforeHandleMessage(data(syncMessage(update)))).rejects.toMatchObject(
      DOCUMENT_TOO_LARGE,
    );
    clock.now += 1000;
    await expect(beforeHandleMessage(data(syncMessage(update)))).resolves.toBeUndefined();
  });

  it("refuses an update it cannot read when the document is full", async () => {
    const { beforeHandleMessage, data } = setup(6000);
    await expect(
      beforeHandleMessage(data(syncMessage(new Uint8Array([9, 9, 9])))),
    ).rejects.toMatchObject(DOCUMENT_TOO_LARGE);
  });

  it("counts changes waiting for missing ones, and drops them when a change fits only without them", async () => {
    const { beforeHandleMessage, document, data, warn } = setup(3000);
    const update = updateOf(document, (nodes) => nodes.set("b", "y".repeat(800)));
    Y.applyUpdate(document, waiting(1500));
    expect(pendingBytes(document)).toBeGreaterThan(1500);

    await expect(beforeHandleMessage(data(syncMessage(update)))).resolves.toBeUndefined();
    expect(pendingBytes(document)).toBe(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("waiting"));
  });

  it("refuses a change that does not fit even without what waits", async () => {
    const { beforeHandleMessage, document, data } = setup(4300);
    const update = updateOf(document, (nodes) => nodes.set("b", "y".repeat(800)));
    Y.applyUpdate(document, waiting(500));
    await expect(beforeHandleMessage(data(syncMessage(update)))).rejects.toMatchObject(
      DOCUMENT_TOO_LARGE,
    );
  });

  it("refuses deletions of what a full document does not have: they would wait for it", async () => {
    const { beforeHandleMessage, data } = setup(6000);
    await expect(
      beforeHandleMessage(data(syncMessage(unknownDeletions(200)))),
    ).rejects.toMatchObject(DOCUMENT_TOO_LARGE);
  });
});

describe("afterHandleMessage: changes waiting for missing ones", () => {
  function setup(limits: { maxDocumentBytes?: number; maxPendingBytes?: number }, content = 0) {
    const collab = hooks(null, true, undefined, {
      maxDocumentBytes: 10_000,
      maxPendingBytes: 2000,
      ...limits,
    });
    const document = new Y.Doc();
    if (content > 0) document.getMap("nodes").set("old", "x".repeat(content));
    const connection = { webSocket: socket(), readOnly: false };
    const data = (update: Uint8Array) => ({
      documentName: `page:${ID}`,
      context: {
        user,
        role: "editor",
        projectId: PROJECT,
        session: { expiresAt: EXPIRES },
      } as CollabContext,
      connection,
      document,
      update: syncMessage(update),
    });
    // A message as Hocuspocus handles it: checked, applied (here: `applied`,
    // what it did to the document), checked again.
    const handle = async (update: Uint8Array, applied = update) => {
      const message = data(update);
      await collab.beforeHandleMessage(message);
      Y.applyUpdate(document, applied);
      await collab.afterHandleMessage(message);
    };
    return { ...collab, document, connection, data, handle };
  }
  const nothing = Y.encodeStateAsUpdate(new Y.Doc());

  it("closes the connection whose message left more waiting than allowed, and drops it", async () => {
    const { handle, document, connection, data, beforeHandleMessage, warn } = setup({});
    await handle(waiting(1000));
    expect(connection.webSocket.close).not.toHaveBeenCalled();
    expect(pendingBytes(document)).toBeGreaterThan(1000);

    await handle(waiting(1500));
    expect(connection.webSocket.close).toHaveBeenCalledWith(
      DOCUMENT_TOO_LARGE.code,
      DOCUMENT_TOO_LARGE.reason,
    );
    expect(pendingBytes(document)).toBe(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("waiting"));
    // What it sent after that is refused before it is applied.
    await expect(beforeHandleMessage(data(waiting(10)))).rejects.toMatchObject(DOCUMENT_TOO_LARGE);
  });

  it("closes it when the document would hold more than its limit with what waits", async () => {
    const { handle, document, connection } = setup(
      { maxDocumentBytes: 5000, maxPendingBytes: 4000 },
      3000,
    );
    // Its message grew what waits by more than it seemed to.
    await handle(nothing, waiting(2500));
    expect(connection.webSocket.close).toHaveBeenCalledWith(
      DOCUMENT_TOO_LARGE.code,
      DOCUMENT_TOO_LARGE.reason,
    );
    expect(pendingBytes(document)).toBe(0);
  });

  it("drops what waits past the bounds without closing a connection that did not add to it", async () => {
    const { handle, document, connection, warn } = setup({});
    Y.applyUpdate(document, waiting(3000));
    await handle(nothing);
    expect(pendingBytes(document)).toBe(0);
    expect(connection.webSocket.close).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("waiting"));
  });

  it("leaves what waits within the bounds", async () => {
    const { handle, document, connection } = setup({});
    await handle(waiting(1500));
    expect(pendingBytes(document)).toBeGreaterThan(1500);
    expect(connection.webSocket.close).not.toHaveBeenCalled();
  });
});

describe("afterLoadDocument: changes waiting for missing ones from elsewhere", () => {
  it("drops what waits past its bound when another instance (Redis) brought it, closing nobody", async () => {
    const { afterLoadDocument, warn } = hooks(null, true, undefined, { maxPendingBytes: 2000 });
    const document = new Y.Doc();
    await afterLoadDocument({ document, documentName: `page:${ID}` });
    Y.applyUpdate(document, waiting(1000), { source: "redis" });
    expect(pendingBytes(document)).toBeGreaterThan(1000);
    Y.applyUpdate(document, waiting(1500), { source: "redis" });
    expect(pendingBytes(document)).toBe(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("waiting"));
  });

  it("drops it when the document would hold more than its limit with it", async () => {
    const { afterLoadDocument } = hooks(null, true, undefined, {
      maxDocumentBytes: 5000,
      maxPendingBytes: 4000,
    });
    const document = new Y.Doc();
    document.getMap("nodes").set("old", "x".repeat(3000));
    await afterLoadDocument({ document, documentName: `page:${ID}` });
    Y.applyUpdate(document, waiting(2500), { source: "redis" });
    expect(pendingBytes(document)).toBe(0);
  });

  it("leaves a client's message to afterHandleMessage, which closes that connection", async () => {
    const { afterLoadDocument } = hooks(null, true, undefined, { maxPendingBytes: 2000 });
    const document = new Y.Doc();
    await afterLoadDocument({ document, documentName: `page:${ID}` });
    Y.applyUpdate(document, waiting(3000), { source: "connection", connection: {} });
    expect(pendingBytes(document)).toBeGreaterThan(3000);
  });

  it("drops what a stored state brought along past its bound when the document is loaded", async () => {
    const { afterLoadDocument } = hooks(null, true, undefined, { maxPendingBytes: 2000 });
    const document = new Y.Doc();
    Y.applyUpdate(document, waiting(3000));
    await afterLoadDocument({ document, documentName: `page:${ID}` });
    expect(pendingBytes(document)).toBe(0);
  });
});

describe("documentStored", () => {
  it("logs documents stored over the warning size, at most once in a while each", () => {
    const { documentStored, warn, clock } = hooks(null, true, undefined, {
      warnDocumentBytes: 1000,
    });
    const doc = new Y.Doc();
    documentStored(doc, `page:${ID}`, 999);
    expect(warn).not.toHaveBeenCalled();
    documentStored(doc, `page:${ID}`, 1001);
    documentStored(doc, `page:${ID}`, 1500);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`page:${ID}`));
    clock.now += 10 * 60_000;
    documentStored(doc, `page:${ID}`, 1500);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("makes the stored size the document's size", () => {
    const sizes = new DocumentSizes();
    const { documentStored } = hooks(null, true, undefined, { sizes });
    const doc = new Y.Doc();
    documentStored(doc, `page:${ID}`, 1234);
    expect(sizes.estimate(doc)).toBe(1234);
  });
});

describe("closeExpiredSessions", () => {
  const connection = (expiresAt: number, webSocket = socket()) => ({
    webSocket,
    context: { session: { expiresAt, checkedAt: 0 } },
  });

  it("closes the sockets of connections whose token expired, even when they never send", () => {
    const expired = connection(EXPIRES);
    const shared = socket();
    const fresh = connection(EXPIRES + 3_600_000);
    const hocuspocus = {
      documents: new Map([
        ["page:a", { getConnections: () => [expired, connection(EXPIRES, shared)] }],
        ["page:b", { getConnections: () => [fresh, connection(EXPIRES, shared)] }],
      ]),
    };

    expect(closeExpiredSessions(hocuspocus, { now: EXPIRES + GRACE, graceMs: GRACE })).toBe(0);
    expect(closeExpiredSessions(hocuspocus, { now: EXPIRES + GRACE + 1, graceMs: GRACE })).toBe(2);
    expect(expired.webSocket.close).toHaveBeenCalledWith(TOKEN_EXPIRED.code, TOKEN_EXPIRED.reason);
    expect(shared.close).toHaveBeenCalledOnce();
    expect(fresh.webSocket.close).not.toHaveBeenCalled();
  });
});

describe("startSessionSweep", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sweeps periodically until stopped", () => {
    vi.useFakeTimers();
    const clock = { now: EXPIRES };
    const connection = {
      webSocket: socket(),
      context: { session: { expiresAt: EXPIRES, checkedAt: 0 } },
    };
    const hocuspocus = { documents: new Map([["page:a", { getConnections: () => [connection] }]]) };
    const stop = startSessionSweep(hocuspocus, {
      intervalMs: 1000,
      graceMs: GRACE,
      now: () => clock.now,
      warn: () => {},
    });

    vi.advanceTimersByTime(1000);
    expect(connection.webSocket.close).not.toHaveBeenCalled();
    clock.now = EXPIRES + GRACE + 1;
    vi.advanceTimersByTime(1000);
    expect(connection.webSocket.close).toHaveBeenCalledOnce();

    stop();
    vi.advanceTimersByTime(5000);
    expect(connection.webSocket.close).toHaveBeenCalledOnce();
  });

  it("checks every connection's access again every so often, when given the lookup", async () => {
    vi.useFakeTimers();
    const connection = {
      webSocket: socket(),
      readOnly: false,
      context: {
        user,
        role: "editor" as const,
        session: { expiresAt: EXPIRES + 3_600_000, checkedAt: EXPIRES },
      },
    };
    const hocuspocus = {
      documents: new Map([[`page:${ID}`, { getConnections: () => [connection] }]]),
    };
    let access: DocumentAccess | null = { role: "editor", projectId: PROJECT, deleted: false };
    const getDocumentAccess = vi.fn(async () => access);
    const stop = startSessionSweep(hocuspocus, {
      intervalMs: 1000,
      accessRecheckMs: 60_000,
      now: () => EXPIRES,
      warn: () => {},
      getDocumentAccess,
    });

    await vi.advanceTimersByTimeAsync(60_000);
    expect(getDocumentAccess).toHaveBeenCalledOnce();
    expect(connection.webSocket.close).not.toHaveBeenCalled();
    // The membership went, and the message saying so never came.
    access = null;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(connection.webSocket.close).toHaveBeenCalledWith(
      ACCESS_CHANGED.code,
      ACCESS_CHANGED.reason,
    );

    stop();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(getDocumentAccess).toHaveBeenCalledTimes(2);
  });

  // The degradation policy: while the database fails, connections keep
  // going for a while, then have to authenticate again (which needs it).
  it("closes a connection whose access could not be confirmed for too long, to try again", async () => {
    vi.useFakeTimers({ now: EXPIRES });
    const connection = {
      webSocket: socket(),
      readOnly: false,
      context: {
        user,
        role: "editor" as const,
        session: { expiresAt: EXPIRES + 3_600_000, checkedAt: EXPIRES },
      },
    };
    const hocuspocus = {
      documents: new Map([[`page:${ID}`, { getConnections: () => [connection] }]]),
    };
    const database = { up: true };
    const getDocumentAccess = vi.fn(async (): Promise<DocumentAccess> => {
      if (!database.up) throw new Error("connection refused");
      return { role: "editor", projectId: PROJECT, deleted: false };
    });
    const warn = vi.fn();
    const stop = startSessionSweep(hocuspocus, {
      intervalMs: 60_000,
      accessRecheckMs: 5 * 60_000,
      accessStaleMs: 15 * 60_000,
      warn,
      getDocumentAccess,
    });

    // Confirmed at 5 min; the database goes down after that.
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(connection.context.session.checkedAt).toBe(EXPIRES + 5 * 60_000);
    database.up = false;
    // Failed checks at 10, 15 min: tolerated.
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(getDocumentAccess).toHaveBeenCalledTimes(3);
    expect(connection.webSocket.close).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("connection refused"));
    // At 20 min it was last confirmed 15 min ago: closed, to reconnect.
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(connection.webSocket.close).toHaveBeenCalledWith(
      ACCESS_UNVERIFIED.code,
      ACCESS_UNVERIFIED.reason,
    );
    expect(collabRefusal(ACCESS_UNVERIFIED.code)).toBeNull();
    stop();
  });

  it("gives up on lookups that hang once the check's deadline passed", async () => {
    vi.useFakeTimers({ now: EXPIRES });
    const stale = (id: string) => ({
      webSocket: socket(),
      readOnly: false,
      context: {
        user: { ...user, id },
        role: "editor" as const,
        session: { expiresAt: EXPIRES + 3_600_000, checkedAt: EXPIRES - 20 * 60_000 },
      },
    });
    const [first, second] = [stale("u1"), stale("u2")];
    const hocuspocus = {
      documents: new Map([[`page:${ID}`, { getConnections: () => [first, second] }]]),
    };
    // The database takes the query and never answers.
    const getDocumentAccess = vi.fn(() => new Promise<DocumentAccess>(() => {}));
    const checked = recheckAccess(hocuspocus, {
      getDocumentAccess,
      warn: () => {},
      deadlineMs: 60_000,
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await checked).toBe(2);
    // The second lookup was not even started: no time was left.
    expect(getDocumentAccess).toHaveBeenCalledOnce();
    for (const { webSocket } of [first, second]) {
      expect(webSocket.close).toHaveBeenCalledWith(
        ACCESS_UNVERIFIED.code,
        ACCESS_UNVERIFIED.reason,
      );
    }
  });
});

describe("recheckAccess", () => {
  const PAGE_A = `page:${ID}`;
  const COMPONENT = "component:6c1e7a2b-3d4f-4a5b-9c8d-7e6f5a4b3c2d";
  const viewer: AuthUser = { id: "u2", name: "viewer", email: "viewer@scribble.test" };
  // Its access confirmed at EXPIRES - 60 s.
  const connection = (who: AuthUser, role: Role, readOnly: boolean) => ({
    webSocket: socket(),
    readOnly,
    context: { user: who, role, session: { expiresAt: EXPIRES, checkedAt: EXPIRES - 60_000 } },
  });
  const now = () => EXPIRES;

  it("closes the sockets of connections that lost access or whose rights changed, one lookup per document and user", async () => {
    const same = connection(user, "editor", false);
    const sameTab = connection(user, "editor", false);
    const promoted = connection(viewer, "viewer", true);
    const deletedComponent = connection(user, "editor", false);
    const removed = connection(viewer, "viewer", true);
    const hocuspocus = {
      documents: new Map([
        [PAGE_A, { getConnections: () => [same, sameTab, promoted] }],
        [COMPONENT, { getConnections: () => [deletedComponent, removed] }],
        ["page:not-a-uuid", { getConnections: () => [connection(user, "editor", false)] }],
      ]),
    };
    // The viewer became an editor of the page and left the project the
    // component is in; the component was deleted (read-only from now on).
    const getDocumentAccess = vi.fn(
      async (ref: DocumentRef, userId: string): Promise<DocumentAccess | null> => {
        if (ref.kind === "page") return { role: "editor", projectId: PROJECT, deleted: false };
        return userId === user.id ? { role: "editor", projectId: PROJECT, deleted: true } : null;
      },
    );

    expect(await recheckAccess(hocuspocus, { getDocumentAccess, warn: () => {}, now })).toBe(3);
    expect(getDocumentAccess).toHaveBeenCalledTimes(4);
    for (const kept of [same, sameTab]) {
      expect(kept.webSocket.close).not.toHaveBeenCalled();
      expect(kept.context.session.checkedAt).toBe(EXPIRES);
    }
    for (const gone of [promoted, deletedComponent, removed]) {
      expect(gone.webSocket.close).toHaveBeenCalledWith(ACCESS_CHANGED.code, ACCESS_CHANGED.reason);
    }
  });

  it("keeps connections confirmed lately when the lookup fails (the database is down)", async () => {
    const kept = connection(user, "editor", false);
    const hocuspocus = { documents: new Map([[PAGE_A, { getConnections: () => [kept] }]]) };
    const warn = vi.fn();
    const getDocumentAccess = async () => {
      throw new Error("connection refused");
    };
    expect(await recheckAccess(hocuspocus, { getDocumentAccess, warn, now })).toBe(0);
    expect(kept.webSocket.close).not.toHaveBeenCalled();
    expect(kept.context.session.checkedAt).toBe(EXPIRES - 60_000);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("connection refused"));
  });

  it("closes those whose access was not confirmed for too long, with a code to try again", async () => {
    const fresh = connection(user, "editor", false);
    const stale = connection(viewer, "viewer", true);
    stale.context.session.checkedAt = EXPIRES - ACCESS_STALE_MS;
    const hocuspocus = {
      documents: new Map([[PAGE_A, { getConnections: () => [fresh, stale] }]]),
    };
    const warn = vi.fn();
    const getDocumentAccess = async () => {
      throw new Error("connection refused");
    };
    expect(await recheckAccess(hocuspocus, { getDocumentAccess, warn, now })).toBe(1);
    expect(fresh.webSocket.close).not.toHaveBeenCalled();
    expect(stale.webSocket.close).toHaveBeenCalledWith(
      ACCESS_UNVERIFIED.code,
      ACCESS_UNVERIFIED.reason,
    );
    // One line for the failures, one for the connections closed.
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe("closeDocumentSockets", () => {
  it("closes each affected socket once, even when it carries several documents", () => {
    const shared = socket();
    const other = socket();
    const untouched = socket();
    const hocuspocus = {
      documents: new Map([
        ["page:a", { getConnections: () => [{ webSocket: shared }, { webSocket: other }] }],
        ["page:b", { getConnections: () => [{ webSocket: shared }] }],
        ["page:c", { getConnections: () => [{ webSocket: untouched }] }],
      ]),
    };

    expect(closeDocumentSockets(hocuspocus, ["page:a", "page:b", "page:a"])).toBe(2);

    expect(shared.close).toHaveBeenCalledOnce();
    expect(shared.close).toHaveBeenCalledWith(ACCESS_CHANGED.code, ACCESS_CHANGED.reason);
    expect(other.close).toHaveBeenCalledOnce();
    expect(untouched.close).not.toHaveBeenCalled();
  });

  it("ignores documents that are not loaded", () => {
    expect(closeDocumentSockets({ documents: new Map() }, ["page:missing"])).toBe(0);
  });
});
