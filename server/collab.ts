import type * as Y from "yjs";
import { ACCESS_CHANGED, ACCESS_UNVERIFIED, TOKEN_EXPIRED } from "../shared/collab-access.ts";
import {
  BUDGET_UNAVAILABLE,
  DOCUMENT_TOO_LARGE,
  DOCUMENT_WARN_BYTES,
  MAX_COLLAB_MESSAGE_BYTES,
  MAX_DOCUMENT_BYTES,
  MAX_PENDING_BYTES,
  MAX_UNSHARED_GROWTH_BYTES,
  UPDATE_TOO_LARGE,
} from "../shared/collab-limits.ts";
import { MIGRATION_ORIGIN, migratePage, pageSchema } from "../shared/page-schema.ts";
import type { AuthUser, VerifiedToken } from "./auth.ts";
import { type BudgetStore, type BudgetVerdict, sharedBudget } from "./collab-budget.ts";
import type { DocumentAccess } from "./db/access.ts";
import { DocumentSizes, dropPending, pendingBytes } from "./document-size.ts";
import { type DocumentRef, parseDocumentName } from "./documents.ts";
import { canWriteDocument, type Role } from "./permissions.ts";
import { type UpdateGrowth, updateGrowth } from "./update-growth.ts";

// How long a connection may outlive its token: clock skew and a renewal still
// on its way (the client renews about a minute before expiry and sends the new
// token right away).
export const SESSION_GRACE_MS = 30_000;
// How often connections that never send are checked for an expired token.
export const SESSION_SWEEP_MS = 30_000;
// How often every connection's access is looked up again (recheckAccess).
export const ACCESS_RECHECK_MS = 5 * 60_000;
// How long a connection may stay open without its access confirmed by the
// database (the lookups fail: it is unavailable). Failures are tolerated
// until then — a passing outage drops nobody —, then the connection is
// closed (ACCESS_UNVERIFIED) and has to authenticate again, which needs the
// database. So a revocation takes effect within this plus one recheck
// period (and ACCESS_CHECK_DEADLINE_MS) of the last successful check, even
// while the database fails.
export const ACCESS_STALE_MS = 15 * 60_000;
// How long one recheck may take: lookups not answered by then (the database
// hangs) count as failed, so a hanging lookup cannot hold the next ones.
export const ACCESS_CHECK_DEADLINE_MS = 60_000;
// How often a document stored over the warning size is logged at most.
export const DOCUMENT_WARN_EVERY_MS = 10 * 60_000;

// For the WebSocket server (ws): frames over the message limit are refused
// before they are buffered (closed with 1009, MESSAGE_TOO_BIG), instead of
// the library's default of 100 MB.
export const COLLAB_WEBSOCKET_OPTIONS = { maxPayload: MAX_COLLAB_MESSAGE_BYTES } as const;

// Until when a connection may be used: the expiry of the token it was last
// authorized with; and when the database last confirmed its access (at
// authentication, token sync and every recheck that got an answer). One
// object per document connection, shared by reference across the copies
// Hocuspocus makes of the context, so the hooks can update it in place.
export interface CollabSession {
  expiresAt: number;
  checkedAt: number;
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
  // How long token sync keeps a connection whose access it cannot look up
  // (ACCESS_STALE_MS; the same for the sweep's recheckAccess).
  accessStaleMs?: number;
  // Size limits (shared/collab-limits.ts), injectable for tests.
  maxMessageBytes?: number;
  maxDocumentBytes?: number;
  maxPendingBytes?: number;
  warnDocumentBytes?: number;
  sizes?: DocumentSizes;
  // The size budget shared by the server's replicas (collab-budget.ts; Redis
  // in production). Without it only this replica's copy is bounded.
  budget?: BudgetStore;
  maxUnsharedBytes?: number;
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
  document: Y.Doc;
  // The whole message as received.
  update: Uint8Array;
  // One per document per client connection, the same object in
  // beforeHandleMessage and afterHandleMessage.
  connection: { webSocket: CollabSocket; readOnly: boolean };
}

interface LoadData {
  documentName: string;
  document: Y.Doc;
}

// How connections are turned away (shared/collab-access.ts). Access that
// could not be confirmed (ACCESS_UNVERIFIED: at authentication, token sync,
// or for ACCESS_STALE_MS) is not a refusal: the client authenticates again,
// later each time, which succeeds once the database answers
// (src/collab/access-retry.ts).
export { ACCESS_CHANGED, ACCESS_UNVERIFIED, TOKEN_EXPIRED };

type CloseEvent = { readonly code: number; readonly reason: string };

// How a growing change the shared budget did not grant is turned away: past
// the limit as the replicas merge the document (the client starts over), or
// not checked for now (the client keeps it and sends it again later).
const BUDGET_REFUSALS: Record<BudgetVerdict, CloseEvent | null> = {
  granted: null,
  over: DOCUMENT_TOO_LARGE,
  unavailable: BUDGET_UNAVAILABLE,
};

// Clients only learn "permission denied" (or that their change was too
// large); the details stay in the server log. `code`/`reason` are what
// Hocuspocus closes the document connection with.
class CollabRefusal extends Error {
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
        readOnly?: boolean;
        context?: Partial<CollabContext> | null;
      }>;
    }
  >;
}

function sessionExpired(session: CollabSession | undefined, now: number, graceMs: number) {
  // A connection without a session was not authenticated by these hooks.
  return session === undefined || now > session.expiresAt + graceMs;
}

// The Yjs update a client's message carries — sync step 2 or an update, in
// a Sync (0) or SyncReply (4) message: y-protocols framing behind the
// document's name — or null for anything else (step 1, presence, auth,
// stateless) and for what cannot be read (Hocuspocus refuses that itself).
export function syncUpdateOf(message: Uint8Array): Uint8Array | null {
  let at = 0;
  const varUint = (): number => {
    let value = 0;
    let scale = 1;
    for (;;) {
      const byte = message[at++];
      if (byte === undefined || scale > 2 ** 49) throw new RangeError("bad varint");
      value += (byte & 0x7f) * scale;
      if (byte < 0x80) return value;
      scale *= 128;
    }
  };
  try {
    const name = varUint();
    at += name;
    const type = varUint();
    if (type !== 0 && type !== 4) return null;
    const step = varUint();
    if (step !== 1 && step !== 2) return null;
    const length = varUint();
    return at + length <= message.length ? message.subarray(at, at + length) : null;
  } catch {
    return null;
  }
}

// Whether a transaction applied a client's message (Hocuspocus' origin for
// those); else it came from another instance (Redis) or the server itself.
function fromConnection(origin: unknown): boolean {
  return (
    typeof origin === "object" &&
    origin !== null &&
    (origin as { source?: unknown }).source === "connection"
  );
}

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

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

// The lookup's answer, or a rejection once `ms` have passed without one (not
// started at all when no time is left).
async function within<T>(lookup: () => Promise<T>, ms: number): Promise<T> {
  if (ms <= 0) throw new Error("the access check ran out of time");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer in ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([lookup(), late]);
  } finally {
    clearTimeout(timer);
  }
}

export interface RecheckOptions {
  getDocumentAccess: CollabDeps["getDocumentAccess"];
  warn?: (message: string) => void;
  now?: () => number;
  // ACCESS_STALE_MS, ACCESS_CHECK_DEADLINE_MS.
  staleMs?: number;
  deadlineMs?: number;
}

// Looks up the access of every open connection again and closes the sockets
// of those that lost it, or whose role (or a component's deletion) changed
// what they may do, so they reconnect and are authorized as they are now.
// After a delete or a permission change the REST API closes them right away
// and tells the other instances over Redis (collab-notifier.ts); pub/sub keeps
// nothing for an instance that missed the message, and token sync only checks
// again when the token is renewed. One lookup per document and user. When
// the database does not answer (a lookup fails, or the check's deadline
// passed before it), the connections keep going while their access was
// confirmed within `staleMs`; the others are closed with ACCESS_UNVERIFIED.
// Returns how many sockets were closed.
export async function recheckAccess(
  hocuspocus: CollabDocuments,
  {
    getDocumentAccess,
    warn = console.warn,
    now = Date.now,
    staleMs = ACCESS_STALE_MS,
    deadlineMs = ACCESS_CHECK_DEADLINE_MS,
  }: RecheckOptions,
): Promise<number> {
  const deadline = now() + deadlineMs;
  const changed = new Set<CollabSocket>();
  const unverified = new Set<CollabSocket>();
  let failed = 0;
  let firstFailure = "";
  for (const [name, document] of hocuspocus.documents) {
    const ref = parseDocumentName(name);
    if (!ref) continue;
    const byUser = new Map<string, ReturnType<typeof document.getConnections>>();
    for (const connection of document.getConnections()) {
      const userId = connection.context?.user?.id;
      if (userId === undefined) continue;
      byUser.set(userId, [...(byUser.get(userId) ?? []), connection]);
    }
    for (const [userId, connections] of byUser) {
      let access: DocumentAccess | null;
      try {
        access = await within(() => getDocumentAccess(ref, userId), deadline - now());
      } catch (error) {
        failed += 1;
        firstFailure ||= `"${name}": ${String(error)}`;
        for (const connection of connections) {
          const checkedAt = connection.context?.session?.checkedAt ?? Number.NEGATIVE_INFINITY;
          if (now() - checkedAt >= staleMs) unverified.add(connection.webSocket);
        }
        continue;
      }
      for (const connection of connections) {
        const writable = access && canWriteDocument(access.role, ref.kind, access);
        if (
          !access ||
          access.role !== connection.context?.role ||
          (connection.readOnly !== undefined && writable === connection.readOnly)
        ) {
          changed.add(connection.webSocket);
        } else if (connection.context?.session) {
          connection.context.session.checkedAt = now();
        }
      }
    }
  }
  if (failed > 0) {
    warn(
      `could not check collab access for ${failed} document(s) and user(s), first ${firstFailure}`,
    );
  }
  for (const socket of changed) {
    socket.close(ACCESS_CHANGED.code, ACCESS_CHANGED.reason);
    unverified.delete(socket);
  }
  for (const socket of unverified) {
    socket.close(ACCESS_UNVERIFIED.code, ACCESS_UNVERIFIED.reason);
  }
  if (unverified.size > 0) {
    warn(
      `closed ${unverified.size} collab connection(s) whose access was not confirmed ` +
        `for ${staleMs / 60_000} min`,
    );
  }
  return changed.size + unverified.size;
}

// Runs closeExpiredSessions periodically and, given the lookup, recheckAccess
// less often; returns the function that stops them.
export function startSessionSweep(
  hocuspocus: CollabDocuments,
  {
    intervalMs = SESSION_SWEEP_MS,
    graceMs = SESSION_GRACE_MS,
    accessRecheckMs = ACCESS_RECHECK_MS,
    accessStaleMs = ACCESS_STALE_MS,
    accessDeadlineMs = ACCESS_CHECK_DEADLINE_MS,
    getDocumentAccess,
    now = Date.now,
    warn = console.warn,
  }: {
    intervalMs?: number;
    graceMs?: number;
    accessRecheckMs?: number;
    accessStaleMs?: number;
    accessDeadlineMs?: number;
    getDocumentAccess?: CollabDeps["getDocumentAccess"];
    now?: () => number;
    warn?: (message: string) => void;
  } = {},
): () => void {
  const timers = [
    setInterval(() => {
      const closed = closeExpiredSessions(hocuspocus, { now: now(), graceMs });
      if (closed > 0) {
        warn(`closed ${closed} collab connection(s) with an expired token`);
      }
    }, intervalMs),
  ];
  if (getDocumentAccess) {
    let checking = false;
    timers.push(
      setInterval(() => {
        if (checking) return;
        checking = true;
        recheckAccess(hocuspocus, {
          getDocumentAccess,
          warn,
          now,
          staleMs: accessStaleMs,
          deadlineMs: accessDeadlineMs,
        })
          .then(
            (closed) => {
              if (closed > 0) warn(`closed ${closed} collab connection(s) at the access check`);
            },
            (error: unknown) => warn(`collab access check failed: ${String(error)}`),
          )
          .finally(() => {
            checking = false;
          });
      }, accessRecheckMs),
    );
  }
  for (const timer of timers) timer.unref?.();
  return () => {
    for (const timer of timers) clearInterval(timer);
  };
}

export function createCollabHooks({
  verifyToken,
  getDocumentAccess,
  warn = console.warn,
  now = Date.now,
  graceMs = SESSION_GRACE_MS,
  accessStaleMs = ACCESS_STALE_MS,
  maxMessageBytes = MAX_COLLAB_MESSAGE_BYTES,
  maxDocumentBytes = MAX_DOCUMENT_BYTES,
  maxPendingBytes = MAX_PENDING_BYTES,
  warnDocumentBytes = DOCUMENT_WARN_BYTES,
  sizes = new DocumentSizes({ now }),
  budget,
  maxUnsharedBytes = MAX_UNSHARED_GROWTH_BYTES,
}: CollabDeps) {
  const shared =
    budget && sharedBudget({ store: budget, limit: maxDocumentBytes, maxUnsharedBytes, warn, now });
  const warned = new WeakMap<Y.Doc, number>();
  // What each document held without having applied it after its last
  // transaction (or drop), to tell when some of it was applied at last.
  const waitingSeen = new WeakMap<Y.Doc, number>();
  // Connections closed after a message of theirs was applied: what they sent
  // after it is still queued in Hocuspocus and is refused unread.
  const closed = new WeakMap<object, CloseEvent>();
  // How much the document held without having applied it before a
  // connection's message (beforeHandleMessage), to tell in
  // afterHandleMessage whether that message added to it.
  const waitingBefore = new WeakMap<object, number>();

  // Forgets what the document holds without having applied it (dropPending).
  function drop(document: Y.Doc): number {
    const bytes = dropPending(document);
    waitingSeen.set(document, 0);
    return bytes;
  }

  // Refuses the message: Hocuspocus drops it (and the ones queued after it)
  // and the socket is closed with `close`.
  function refuse(data: MessageData, close: CloseEvent, why: string): never {
    warn(`closing collab connection to "${data.documentName}": ${why}`);
    data.connection.webSocket.close(close.code, close.reason);
    throw new CollabRefusal(why, close);
  }

  // What applying a client's message may do to the document's size, read
  // from it and the document before it is applied (update-growth.ts): what
  // it may add — its structs, the runs it splits, what it adds to the delete
  // set, what it makes wait — and what it certainly frees. Null for
  // messages that change no document.
  function growthOf(data: MessageData): UpdateGrowth | null {
    const update = syncUpdateOf(data.update);
    return update && updateGrowth(data.document, update);
  }

  // Whether applying the message could grow the document past its limit:
  // what it holds (applied and waiting) by the estimate, then measured again
  // (at most every few seconds) in case deletions made room, plus what the
  // message may add less what it frees. A message that frees more than it
  // adds always passes here, on this copy (outgrowsMerged then counts what
  // it adds unless it only deletes), so a full document can be cleaned up;
  // so does one
  // that adds nothing (a fresh client's sync step 2, deletions of what is
  // deleted already). What waits for changes the server does not have may
  // never be applied: when the message fits without it, it is dropped to
  // make room (dropPending: whoever made it sends it again with its next
  // sync), so changes nobody can see never keep a page full.
  function outgrows(data: MessageData, growth: UpdateGrowth): boolean {
    const grows = growth.adds - growth.frees;
    if (grows <= 0) return false;
    const { document } = data;
    const fits = (held: number) => held + grows <= maxDocumentBytes;
    if (fits(sizes.estimate(document)) || fits(sizes.settle(document))) return false;
    const waiting = pendingBytes(document);
    if (waiting === 0 || !fits(sizes.settle(document) - waiting)) return true;
    drop(document);
    warn(
      `dropped ${megabytes(waiting)} of changes waiting for missing ones in "${data.documentName}" ` +
        `to make room for a change (at most ${megabytes(maxDocumentBytes)})`,
    );
    return false;
  }

  // Whether the message would grow the document past its limit as the
  // replicas merge it: what a change may add is reserved in the total they
  // share first (collab-budget.ts), whatever it frees — other replicas may
  // free the same meanwhile, each counting it as room for what they add,
  // while merged it is freed once. What is freed lowers the total when a
  // store (or the re-base below) measures a state that has it. A deletion
  // alone (no structs: what it adds is runs in the delete set and the splits
  // they cause) that frees more than it adds on this copy is not refused
  // (see outgrows), so a full document can be cleaned up; what it adds is
  // added to the total whatever the limit. When the total says no, it may
  // still count what deletions here removed since it was last re-based (at
  // the last store): this copy is measured again (at most every few
  // seconds), the total re-based on it, and the change asked for once more.
  // Returns how the message is refused, null when it may be applied: a
  // change the budget cannot be asked about now, and that this replica may
  // not accept without it, is refused for now (BUDGET_UNAVAILABLE), not as
  // too large — it may well fit, and its client sends it again.
  async function outgrowsMerged(
    data: MessageData,
    growth: UpdateGrowth,
  ): Promise<CloseEvent | null> {
    if (!shared || growth.adds <= 0) return null;
    const { document, documentName } = data;
    const change = { bytes: growth.adds, clocks: growth.clocks };
    // Structs reach clocks; a deletion alone reaches none.
    const deletionOnly = growth.clocks.size === 0;
    if (deletionOnly && growth.adds <= growth.frees) {
      shared.grew(documentName, change.bytes, change.clocks, sizes.estimate(document));
      return null;
    }
    const first = await shared.reserve(documentName, change, sizes.estimate(document));
    if (first !== "over") return BUDGET_REFUSALS[first];
    const held = sizes.settle(document);
    if (held + change.bytes > maxDocumentBytes) return DOCUMENT_TOO_LARGE;
    await shared.rebase(document, documentName, held);
    return BUDGET_REFUSALS[await shared.reserve(documentName, change, held)];
  }

  // Why the document holds too much without having applied it: more than
  // that may on its own, or more than the document may with it. Null when
  // it is within bounds.
  function overheld(document: Y.Doc): string | null {
    const waiting = pendingBytes(document);
    if (waiting === 0) return null;
    if (waiting > maxPendingBytes) {
      return `${megabytes(waiting)} of changes waiting for missing ones (at most ${megabytes(maxPendingBytes)})`;
    }
    if (sizes.estimate(document) > maxDocumentBytes && sizes.settle(document) > maxDocumentBytes) {
      return (
        `${megabytes(waiting)} of changes waiting for missing ones ` +
        `would make the document hold over ${megabytes(maxDocumentBytes)}`
      );
    }
    return null;
  }

  // Converts a page document just loaded to the current page schema (see
  // afterLoadDocument); its growth goes to the shared total.
  function convert(document: Y.Doc, documentName: string): void {
    const grown: { bytes: number; clocks: Map<number, number> }[] = [];
    const onUpdate = (update: Uint8Array, origin: unknown, _: Y.Doc, tx: Y.Transaction) => {
      if (origin !== MIGRATION_ORIGIN) return;
      const clocks = new Map<number, number>();
      for (const [client, clock] of tx.afterState) {
        if (tx.beforeState.get(client) !== clock) clocks.set(client, clock);
      }
      grown.push({ bytes: update.byteLength, clocks });
    };
    document.on("update", onUpdate);
    const from = pageSchema(document);
    try {
      migratePage(document);
    } catch (error) {
      warn(`could not convert "${documentName}" from page schema ${from}: ${String(error)}`);
      throw error;
    } finally {
      document.off("update", onUpdate);
    }
    for (const { bytes, clocks } of grown) {
      shared?.grew(documentName, bytes, clocks, sizes.estimate(document));
    }
  }

  // The token verified and the access looked up: `access` is undefined when
  // the lookup failed (the database is unavailable), null for no access.
  async function authorize(token: string, documentName: string) {
    const deny = (reason: string, close: CloseEvent = ACCESS_CHANGED): never => {
      warn(`rejected collab access to "${documentName}": ${reason}`);
      throw new CollabRefusal("forbidden", close);
    };

    let verified: VerifiedToken;
    try {
      verified = await verifyToken(token);
    } catch (error) {
      return deny(error instanceof Error ? error.message : "invalid token", TOKEN_EXPIRED);
    }
    const ref = parseDocumentName(documentName) ?? deny("unknown document name");
    let access: DocumentAccess | null | undefined;
    try {
      access = await getDocumentAccess(ref, verified.user.id);
    } catch (error) {
      warn(`could not look up collab access to "${documentName}": ${String(error)}`);
    }
    return { verified, ref, access, deny };
  }

  return {
    // Runs once per document per connection. Viewers (and everyone on a
    // soft-deleted component) get a read-only connection: Hocuspocus then
    // refuses their document updates server-side. Nobody gets in while the
    // access cannot be looked up.
    async onAuthenticate(data: AuthenticateData): Promise<CollabContext> {
      const { verified, ref, access, deny } = await authorize(data.token, data.documentName);
      if (access === undefined) {
        throw new CollabRefusal("access not verified", ACCESS_UNVERIFIED);
      }
      // Missing document and "not a member" are deliberately the same answer.
      const granted = access ?? deny("no access");
      data.connectionConfig.readOnly = !canWriteDocument(granted.role, ref.kind, {
        deleted: granted.deleted,
      });
      return {
        user: verified.user,
        role: granted.role,
        projectId: granted.projectId,
        session: { expiresAt: verified.expiresAt, checkedAt: now() },
      };
    },

    // Runs when the client re-sends a (renewed) token: the connection then
    // lives until the new token expires. Any failure closes the socket, so a
    // lost membership or changed role takes effect: the client reconnects and
    // is authenticated again with its current role. (Hocuspocus itself would
    // only close the document inside the socket, which leaves the provider
    // idle.) When the access cannot be looked up, the connection is kept as
    // the access check keeps it: while its access was confirmed within
    // `accessStaleMs` (ACCESS_STALE_MS); else it is closed with
    // ACCESS_UNVERIFIED.
    async onTokenSync(data: TokenSyncData): Promise<void> {
      try {
        const { verified, access, deny } = await authorize(data.token, data.documentName);
        if (verified.user.id !== data.context.user.id) {
          deny(`token of another user (${verified.user.id})`);
        }
        const { session } = data.context;
        if (access === undefined) {
          if (now() - session.checkedAt >= accessStaleMs) {
            throw new CollabRefusal("access not verified", ACCESS_UNVERIFIED);
          }
          session.expiresAt = verified.expiresAt;
          return;
        }
        const granted = access ?? deny("no access");
        if (granted.role !== data.context.role) {
          warn(`role changed on "${data.documentName}": ${data.context.role} -> ${granted.role}`);
          throw new CollabRefusal("role changed", ACCESS_CHANGED);
        }
        session.expiresAt = verified.expiresAt;
        session.checkedAt = now();
      } catch (error) {
        const close = error instanceof CollabRefusal ? error : ACCESS_CHANGED;
        data.connection.webSocket.close(close.code, close.reason);
        throw error;
      }
    },

    // Runs before every message from a client (updates, presence, token
    // sync), and refuses it — the socket is closed, so it is not applied:
    // - once the token has expired (past the grace period); the provider
    //   reconnects with its current token and is authenticated again;
    // - when it is over the message limit, or when it could grow the
    //   document past the document limit (shared/collab-limits.ts) — by what
    //   applying it may add (update-growth.ts: deletions too), counting what
    //   the document holds without having applied it, and, given the shared
    //   budget, what other replicas accepted (outgrowsMerged). Then the
    //   provider would send the same change again on reconnect (in its sync
    //   step 2) and be refused again: the client recognizes these codes and
    //   starts over from the server's copy instead (src/collab/refusal.ts);
    // - for now (BUDGET_UNAVAILABLE), when the shared budget does not answer
    //   and this replica may accept no more growth without it: the client
    //   keeps the change and connects again later (src/collab/budget-retry.ts),
    //   sending it once more with its sync;
    // - when afterHandleMessage closed its connection after an earlier one.
    async beforeHandleMessage(data: MessageData): Promise<void> {
      const shut = closed.get(data.connection);
      if (shut) {
        throw new CollabRefusal("connection closed", shut);
      }
      if (sessionExpired(data.context.session, now(), graceMs)) {
        refuse(data, TOKEN_EXPIRED, "token expired");
      }
      const bytes = data.update.byteLength;
      if (bytes > maxMessageBytes) {
        refuse(
          data,
          UPDATE_TOO_LARGE,
          `message of ${megabytes(bytes)} is over ${megabytes(maxMessageBytes)}`,
        );
      }
      // Read-only connections: Hocuspocus drops their changes anyway.
      const growth = data.connection.readOnly ? null : growthOf(data);
      if (growth && outgrows(data, growth)) {
        refuse(data, DOCUMENT_TOO_LARGE, `document would grow past ${megabytes(maxDocumentBytes)}`);
      }
      const merged = growth && (await outgrowsMerged(data, growth));
      if (merged) {
        refuse(
          data,
          merged,
          merged === BUDGET_UNAVAILABLE
            ? "a growing change could not be checked against the shared size budget (for now)"
            : `document would grow past ${megabytes(maxDocumentBytes)} with changes on other replicas`,
        );
      }
      // What its update event will not show (the runs it splits, what it
      // adds to the delete set) is counted now.
      if (growth) sizes.add(data.document, growth.unseen);
      waitingBefore.set(data.connection, pendingBytes(data.document));
    },

    // Runs after every message Hocuspocus applied. What the message did to
    // what waits for missing changes (Yjs emits no update for that) is only
    // known now: when the document holds too much of it (overheld), it is
    // dropped, and a connection whose message added to it is closed like a
    // refusal (DOCUMENT_TOO_LARGE, so the client starts over instead of
    // sending it again) — its later messages, already queued, are refused
    // unread. Changes that wait are dropped whole: they do not say whose they
    // are, and whoever sent the rest sends it again when it next syncs.
    async afterHandleMessage(data: MessageData): Promise<void> {
      const before = waitingBefore.get(data.connection) ?? 0;
      waitingBefore.delete(data.connection);
      const why = overheld(data.document);
      if (!why) return;
      const dropped = drop(data.document);
      if (dropped <= before) {
        warn(`dropped changes waiting in "${data.documentName}": ${why}`);
        return;
      }
      closed.set(data.connection, DOCUMENT_TOO_LARGE);
      warn(`closing collab connection to "${data.documentName}", its changes dropped: ${why}`);
      data.connection.webSocket.close(DOCUMENT_TOO_LARGE.code, DOCUMENT_TOO_LARGE.reason);
    },

    // Runs once a document is loaded (with what it was stored with, and
    // before anyone uses it). Changes that reach it other than in a client's
    // message — from other instances over Redis, which applies them without
    // these hooks — are bounded the same way after each transaction; there is
    // nobody to close, what waits is dropped (the instance that sent it
    // still has the rest and sends it again with its next sync). A client's
    // message is left to afterHandleMessage, which closes that connection.
    // Given the shared budget, what waited and is applied at last (in any
    // transaction) is added to the total: its reservation may have aged out
    // meanwhile (collab-budget.ts).
    //
    // A page stored before the latest page schema step is converted here
    // (shared/page-schema.ts migratePage), before any client syncs — after
    // the copy of an instance that has the page open was merged in (the
    // Redis extension's own afterLoadDocument runs first and waits up to a
    // second for it), so a page another instance converted already is left
    // as it is; two instances loading it at once both convert it, and their
    // conversions merge into one (page-schema.ts). The conversion is the
    // server's own change: Hocuspocus stores it (debounced, as any change
    // not from Redis) and sends it to the other instances; its growth,
    // which no client's message reserved, is added to the shared total
    // (`grew`) until that store re-bases it. A step that fails leaves the
    // page as it was and the load fails (logged): nobody edits a page half
    // converted.
    async afterLoadDocument({ document, documentName }: LoadData): Promise<void> {
      const bound = () => {
        const why = overheld(document);
        if (!why) return;
        drop(document);
        warn(`dropped changes waiting in "${documentName}": ${why}`);
      };
      bound();
      waitingSeen.set(document, pendingBytes(document));
      document.on("afterTransaction", (transaction: Y.Transaction) => {
        const before = waitingSeen.get(document) ?? 0;
        const waiting = pendingBytes(document);
        waitingSeen.set(document, waiting);
        if (shared && waiting < before) {
          const clocks = new Map<number, number>();
          for (const [client, clock] of transaction.afterState) {
            if (transaction.beforeState.get(client) !== clock) clocks.set(client, clock);
          }
          shared.grew(documentName, before - waiting, clocks, sizes.estimate(document));
        }
        if (!fromConnection(transaction.origin)) bound();
      });
      if (parseDocumentName(documentName)?.kind === "page") convert(document, documentName);
    },

    // Called with every state stored (index.ts), synchronously after it was
    // encoded: its size is the document's exact size from now on, and the
    // shared total is re-based on it; one over the warning size is logged
    // (at most every DOCUMENT_WARN_EVERY_MS per document).
    documentStored(document: Y.Doc, documentName: string, bytes: number): void {
      sizes.set(document, bytes);
      void shared?.rebase(document, documentName, bytes);
      if (bytes <= warnDocumentBytes) return;
      const last = warned.get(document);
      if (last !== undefined && now() - last < DOCUMENT_WARN_EVERY_MS) return;
      warned.set(document, now());
      warn(
        `collab document "${documentName}" is ${megabytes(bytes)} stored ` +
          `(changes are refused past ${megabytes(maxDocumentBytes)})`,
      );
    },
  };
}
