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
