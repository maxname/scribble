import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { DOCUMENT_TOO_LARGE, UPDATE_TOO_LARGE } from "../shared/collab-limits.ts";
import type { AuthUser, VerifiedToken } from "./auth.ts";
import {
  ACCESS_CHANGED,
  type CollabContext,
  closeDocumentSockets,
  closeExpiredSessions,
  createCollabHooks,
  startSessionSweep,
  TOKEN_EXPIRED,
} from "./collab.ts";
import type { DocumentAccess } from "./db/access.ts";
import { DocumentSizes } from "./document-size.ts";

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
    "maxMessageBytes" | "maxDocumentBytes" | "warnDocumentBytes" | "sizes"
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
        session: { expiresAt: EXPIRES },
      });
      expect(data.connectionConfig.readOnly).toBe(false);
    }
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
      session: { expiresAt: EXPIRES - 1000 },
    };
    return { token, documentName: `page:${ID}`, context, connection: { webSocket } };
  };

  it("keeps the connection while the role is unchanged and extends the session", async () => {
    const { onTokenSync } = hooks({ role: "editor", projectId: PROJECT, deleted: false });
    const data = sync();
    const session = data.context.session;
    await expect(onTokenSync(data)).resolves.toBeUndefined();
    // The same object: Hocuspocus keeps copies of the context that share it.
    expect(data.context.session).toBe(session);
    expect(session.expiresAt).toBe(EXPIRES);
    expect(data.connection.webSocket.close).not.toHaveBeenCalled();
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
    context: { session: { expiresAt } },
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
    const connection = { webSocket: socket(), context: { session: { expiresAt: EXPIRES } } };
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
