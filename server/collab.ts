import type { AuthUser, VerifiedToken } from "./auth.ts";
import type { DocumentAccess } from "./db/access.ts";
import { type DocumentRef, parseDocumentName } from "./documents.ts";
import { canWriteDocument, type Role } from "./permissions.ts";

// How long a connection may outlive its token: clock skew and a renewal still
// on its way (the client renews about a minute before expiry and sends the new
// token right away).
export const SESSION_GRACE_MS = 30_000;
// How often connections that never send are checked for an expired token.
export const SESSION_SWEEP_MS = 30_000;

// Until when a connection may be used: the expiry of the token it was last
// authorized with. One object per document connection, shared by reference
// across the copies Hocuspocus makes of the context, so token sync can extend
// it in place.
export interface CollabSession {
  expiresAt: number;
}

// Hocuspocus connection context, available to every hook after authentication.
export interface CollabContext {
  user: AuthUser;
  role: Role;
  projectId: string;
  session: CollabSession;
}

export interface CollabDeps {
  verifyToken(token: string): Promise<VerifiedToken>;
  getDocumentAccess(ref: DocumentRef, userId: string): Promise<DocumentAccess | null>;
  warn?(message: string): void;
  // Injectable for tests.
  now?(): number;
  graceMs?: number;
}

interface CollabSocket {
  close(code?: number, reason?: string): void;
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
  connection: { webSocket: CollabSocket };
}

interface MessageData {
  documentName: string;
  context: CollabContext;
  connection: { webSocket: CollabSocket };
}

export const ACCESS_CHANGED = { code: 4403, reason: "access changed" } as const;
// Hocuspocus' own code for authentication problems. Like any close, it makes
// the provider reconnect, and the reconnect authenticates with the current
// (renewed) token.
export const TOKEN_EXPIRED = { code: 4401, reason: "token expired" } as const;

type CloseEvent = { readonly code: number; readonly reason: string };

// Clients only learn "permission denied"; the reason stays in the server log.
// `code`/`reason` are what Hocuspocus closes the document connection with.
class CollabAccessError extends Error {
  readonly code: number;
  readonly reason: string;

  constructor(message: string, close: CloseEvent) {
    super(message);
    this.code = close.code;
    this.reason = close.reason;
  }
}

// The subset of the Hocuspocus instance needed to drop connections.
interface CollabDocuments {
  documents: Map<
    string,
    {
      getConnections(): Array<{
        webSocket: CollabSocket;
        context?: { session?: CollabSession } | null;
      }>;
    }
  >;
}

function sessionExpired(session: CollabSession | undefined, now: number, graceMs: number) {
  // A connection without a session was not authenticated by these hooks.
  return session === undefined || now > session.expiresAt + graceMs;
}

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
  const sockets = new Set<CollabSocket>();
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

// Closes the sockets of connections whose token expired (past the grace
// period). beforeHandleMessage catches those that send; this catches those
// that only listen — they would otherwise keep receiving others' updates and
// presence. The provider reconnects with its current token.
export function closeExpiredSessions(
  hocuspocus: CollabDocuments,
  { now, graceMs = SESSION_GRACE_MS }: { now: number; graceMs?: number },
): number {
  const sockets = new Set<CollabSocket>();
  for (const document of hocuspocus.documents.values()) {
    for (const connection of document.getConnections()) {
      if (sessionExpired(connection.context?.session, now, graceMs)) {
        sockets.add(connection.webSocket);
      }
    }
  }
  for (const socket of sockets) {
    socket.close(TOKEN_EXPIRED.code, TOKEN_EXPIRED.reason);
  }
  return sockets.size;
}

// Runs closeExpiredSessions periodically; returns the function that stops it.
export function startSessionSweep(
  hocuspocus: CollabDocuments,
  {
    intervalMs = SESSION_SWEEP_MS,
    graceMs = SESSION_GRACE_MS,
    now = Date.now,
    warn = console.warn,
  }: {
    intervalMs?: number;
    graceMs?: number;
    now?: () => number;
    warn?: (message: string) => void;
  } = {},
): () => void {
  const timer = setInterval(() => {
    const closed = closeExpiredSessions(hocuspocus, { now: now(), graceMs });
    if (closed > 0) {
      warn(`closed ${closed} collab connection(s) with an expired token`);
    }
  }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

export function createCollabHooks({
  verifyToken,
  getDocumentAccess,
  warn = console.warn,
  now = Date.now,
  graceMs = SESSION_GRACE_MS,
}: CollabDeps) {
  async function authorize(token: string, documentName: string) {
    const deny = (reason: string, close: CloseEvent = ACCESS_CHANGED): never => {
      warn(`rejected collab access to "${documentName}": ${reason}`);
      throw new CollabAccessError("forbidden", close);
    };

    let verified: VerifiedToken;
    try {
      verified = await verifyToken(token);
    } catch (error) {
      return deny(error instanceof Error ? error.message : "invalid token", TOKEN_EXPIRED);
    }
    const ref = parseDocumentName(documentName) ?? deny("unknown document name");
    // Missing document and "not a member" are deliberately the same answer.
    const access = (await getDocumentAccess(ref, verified.user.id)) ?? deny("no access");
    return { verified, ref, access, deny };
  }

  return {
    // Runs once per document per connection. Viewers (and everyone on a
    // soft-deleted component) get a read-only connection: Hocuspocus then
    // refuses their document updates server-side.
    async onAuthenticate(data: AuthenticateData): Promise<CollabContext> {
      const { verified, ref, access } = await authorize(data.token, data.documentName);
      data.connectionConfig.readOnly = !canWriteDocument(access.role, ref.kind, {
        deleted: access.deleted,
      });
      return {
        user: verified.user,
        role: access.role,
        projectId: access.projectId,
        session: { expiresAt: verified.expiresAt },
      };
    },

    // Runs when the client re-sends a (renewed) token: the connection then
    // lives until the new token expires. Any failure closes the socket, so a
    // lost membership or changed role takes effect: the client reconnects and
    // is authenticated again with its current role. (Hocuspocus itself would
    // only close the document inside the socket, which leaves the provider
    // idle.)
    async onTokenSync(data: TokenSyncData): Promise<void> {
      try {
        const { verified, access, deny } = await authorize(data.token, data.documentName);
        if (verified.user.id !== data.context.user.id) {
          deny(`token of another user (${verified.user.id})`);
        }
        if (access.role !== data.context.role) {
          warn(`role changed on "${data.documentName}": ${data.context.role} -> ${access.role}`);
          throw new CollabAccessError("role changed", ACCESS_CHANGED);
        }
        data.context.session.expiresAt = verified.expiresAt;
      } catch (error) {
        const close = error instanceof CollabAccessError ? error : ACCESS_CHANGED;
        data.connection.webSocket.close(close.code, close.reason);
        throw error;
      }
    },

    // Runs before every message from a client (updates, presence, token
    // sync). Once the token has expired (past the grace period) the message
    // is refused and the socket closed; the provider reconnects with its
    // current token and is authenticated again.
    async beforeHandleMessage(data: MessageData): Promise<void> {
      if (!sessionExpired(data.context.session, now(), graceMs)) {
        return;
      }
      warn(`closing collab connection to "${data.documentName}": token expired`);
      data.connection.webSocket.close(TOKEN_EXPIRED.code, TOKEN_EXPIRED.reason);
      throw new CollabAccessError("token expired", TOKEN_EXPIRED);
    },
  };
}
