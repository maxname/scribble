import { describe, expect, it, vi } from "vitest";
import type { AuthUser } from "./auth.ts";
import {
  ACCESS_CHANGED,
  type CollabContext,
  closeDocumentSockets,
  createCollabHooks,
} from "./collab.ts";
import type { DocumentAccess } from "./db/access.ts";

const ID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const PROJECT = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const user: AuthUser = { id: "u1", name: "dev", email: "dev@scribble.test" };

function hooks(access: DocumentAccess | null, tokenValid = true) {
  const getDocumentAccess = vi.fn(async () => access);
  const warn = vi.fn();
  const collab = createCollabHooks({
    verifyToken: async () => {
      if (!tokenValid) {
        throw new Error("signature verification failed");
      }
      return user;
    },
    getDocumentAccess,
    warn,
  });
  return { ...collab, getDocumentAccess, warn };
}

function authData(documentName = `page:${ID}`) {
  return { token: "t", documentName, connectionConfig: { readOnly: false } };
}

describe("onAuthenticate", () => {
  it("gives editors and owners a writable connection and fills the context", async () => {
    for (const role of ["owner", "editor"] as const) {
      const { onAuthenticate } = hooks({ role, projectId: PROJECT, deleted: false });
      const data = authData();
      await expect(onAuthenticate(data)).resolves.toEqual({ user, role, projectId: PROJECT });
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
  const context: CollabContext = { user, role: "editor", projectId: PROJECT };
  const data = { token: "t", documentName: `page:${ID}`, context };

  it("keeps the connection while the role is unchanged", async () => {
    const { onTokenSync } = hooks({ role: "editor", projectId: PROJECT, deleted: false });
    await expect(onTokenSync(data)).resolves.toBeUndefined();
  });

  it("closes the connection when the role changed", async () => {
    const { onTokenSync } = hooks({ role: "viewer", projectId: PROJECT, deleted: false });
    await expect(onTokenSync(data)).rejects.toThrow("role changed");
  });

  it("closes the connection when access is gone", async () => {
    const { onTokenSync } = hooks(null);
    await expect(onTokenSync(data)).rejects.toThrow("forbidden");
  });

  it("closes the connection when the new token is invalid", async () => {
    const { onTokenSync } = hooks({ role: "editor", projectId: PROJECT, deleted: false }, false);
    await expect(onTokenSync(data)).rejects.toThrow("forbidden");
  });
});

describe("closeDocumentSockets", () => {
  const socket = () => ({ close: vi.fn() });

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
