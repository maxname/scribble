import type { AuthUser } from "./auth.ts";
import type { DocumentAccess } from "./db/access.ts";
import { type DocumentRef, parseDocumentName } from "./documents.ts";
import { canWriteDocument, type Role } from "./permissions.ts";

// Hocuspocus connection context, available to every hook after authentication.
export interface CollabContext {
  user: AuthUser;
  role: Role;
  projectId: string;
}

export interface CollabDeps {
  verifyToken(token: string): Promise<AuthUser>;
  getDocumentAccess(ref: DocumentRef, userId: string): Promise<DocumentAccess | null>;
  warn?(message: string): void;
}

// The subset of the Hocuspocus hook payloads these hooks use.
interface AuthenticateData {
  token: string;
  documentName: string;
  connectionConfig: { readOnly: boolean };
}

interface TokenSyncData {
  token: string;
  documentName: string;
  context: CollabContext;
}

// Clients only learn "permission denied"; the reason stays in the server log.
class CollabAccessError extends Error {}

// The subset of the Hocuspocus instance needed to drop connections.
interface CollabDocuments {
  documents: Map<
    string,
    { getConnections(): Array<{ webSocket: { close(code?: number, reason?: string): void } }> }
  >;
}

export const ACCESS_CHANGED = { code: 4403, reason: "access changed" } as const;

// Makes clients of these documents reconnect so they are re-authorized with
// their current permissions (after a delete, role change or removal).
// Hocuspocus' own closeConnections() only closes the document inside the
// multiplexed socket: updates stop, but the provider neither reconnects nor
// learns that access changed. Closing the socket triggers the provider's
// normal reconnect, which re-authenticates every document on that socket.
export function closeDocumentSockets(
  hocuspocus: CollabDocuments,
  names: readonly string[],
): number {
  const sockets = new Set<{ close(code?: number, reason?: string): void }>();
  for (const name of new Set(names)) {
    for (const connection of hocuspocus.documents.get(name)?.getConnections() ?? []) {
      sockets.add(connection.webSocket);
    }
  }
  for (const socket of sockets) {
    socket.close(ACCESS_CHANGED.code, ACCESS_CHANGED.reason);
  }
  return sockets.size;
}

export function createCollabHooks({
  verifyToken,
  getDocumentAccess,
  warn = console.warn,
}: CollabDeps) {
  async function authorize(token: string, documentName: string) {
    const deny = (reason: string): never => {
      warn(`rejected collab access to "${documentName}": ${reason}`);
      throw new CollabAccessError("forbidden");
    };

    let user: AuthUser;
    try {
      user = await verifyToken(token);
    } catch (error) {
      return deny(error instanceof Error ? error.message : "invalid token");
    }
    const ref = parseDocumentName(documentName) ?? deny("unknown document name");
    // Missing document and "not a member" are deliberately the same answer.
    const access = (await getDocumentAccess(ref, user.id)) ?? deny("no access");
    return { user, ref, access };
  }

  return {
    // Runs once per document per connection. Viewers (and everyone on a
    // soft-deleted component) get a read-only connection: Hocuspocus then
    // refuses their document updates server-side.
    async onAuthenticate(data: AuthenticateData): Promise<CollabContext> {
      const { user, ref, access } = await authorize(data.token, data.documentName);
      data.connectionConfig.readOnly = !canWriteDocument(access.role, ref.kind, {
        deleted: access.deleted,
      });
      return { user, role: access.role, projectId: access.projectId };
    },

    // Runs when the client re-sends a (refreshed) token. Throwing closes the
    // connection, so a lost membership or changed role takes effect: the
    // client reconnects and is authenticated again with its current role.
    async onTokenSync(data: TokenSyncData): Promise<void> {
      const { access } = await authorize(data.token, data.documentName);
      if (access.role !== data.context.role) {
        warn(`role changed on "${data.documentName}": ${data.context.role} -> ${access.role}`);
        throw new CollabAccessError("role changed");
      }
    },
  };
}
