// The collab hooks against a real in-memory Hocuspocus server, a real token
// verifier and the real provider: a connection lives as long as its token
// (plus a grace period), token sync extends it, and an expired one is closed
// so the provider reconnects with a fresh token.

import {
  HocuspocusProvider,
  HocuspocusProviderWebsocket,
  WebSocketStatus,
} from "@hocuspocus/provider";
import { Server } from "@hocuspocus/server";
import { decodeJwt, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { accessRetry } from "../src/collab/access-retry.ts";
import { createTokenVerifier } from "./auth.ts";
import {
  ACCESS_CHANGED,
  ACCESS_STALE_MS,
  ACCESS_UNVERIFIED,
  type CollabContext,
  closeExpiredSessions,
  createCollabHooks,
  recheckAccess,
  TOKEN_EXPIRED,
} from "./collab.ts";
import type { DocumentAccess } from "./db/access.ts";

const issuer = "http://localhost:8080/realms/scribble";
const clientId = "scribble-web";
const PROJECT = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const PAGE = "page:3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const GRACE = 1000;

let keys: Awaited<ReturnType<typeof generateKeyPair>>;
beforeAll(async () => {
  keys = await generateKeyPair("RS256");
});

// A token valid for `seconds` of real time (the verifier checks real time; the
// hooks' clock below is moved by hand).
function token(seconds: number) {
  return new SignJWT({ sub: "u1", azp: clientId, email: "dev@scribble.test" })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(issuer)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + seconds)
    .sign(keys.privateKey);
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

const cleanup: Array<() => unknown> = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) {
    await step();
  }
});

// `firstToken`: how long the provider's first token is valid, in seconds
// (negative: already expired, so the provider is turned away). `retry`: the
// provider authenticates again by itself when the server could not confirm
// its access, as useCollabDoc has it do (quickly here).
async function setup(firstToken = 60, { retry = false } = {}) {
  // Hocuspocus logs every rejected message; the tests check the outcome.
  vi.spyOn(console, "error").mockImplementation(() => {});
  cleanup.push(() => vi.restoreAllMocks());

  const clock = { now: Date.now() };
  // The user's access to the page as the database has it now (`down`: the
  // database does not answer).
  const access: { current: DocumentAccess | null; down: boolean } = {
    current: { role: "editor", projectId: PROJECT, deleted: false },
    down: false,
  };
  let lookups = 0;
  const getDocumentAccess = async () => {
    lookups += 1;
    if (access.down) throw new Error("connection refused");
    return access.current;
  };
  const collab = createCollabHooks({
    verifyToken: createTokenVerifier({ issuer, clientId, getKey: async () => keys.publicKey }),
    getDocumentAccess,
    warn: () => {},
    now: () => clock.now,
    graceMs: GRACE,
  });
  // What the server accepted: every change applied to the page, as JSON.
  const applied: Array<Record<string, unknown>> = [];
  const server = new Server<CollabContext>({
    address: "127.0.0.1",
    port: 0,
    quiet: true,
    stopOnSignals: false,
    onAuthenticate: collab.onAuthenticate,
    onTokenSync: collab.onTokenSync,
    beforeHandleMessage: collab.beforeHandleMessage,
    onChange: async ({ document }) => {
      applied.push(document.getMap("nodes").toJSON());
    },
  });
  await server.listen();
  cleanup.push(() => server.destroy());

  let current = await token(firstToken);
  // Just past the first token and the grace period on the hooks' clock. The
  // token's `exp` is whole seconds, cut down from when it was signed: counting
  // from `clock.now` instead is a second late whenever a second ticks over
  // between the clock's start and the signing, and the session is not yet
  // expired then.
  const firstExpired = (decodeJwt(current).exp ?? 0) * 1000 + GRACE + 1;
  const closes: number[] = [];
  const doc = new Y.Doc();
  let synced = false;
  let denied = false;
  // Why the provider was turned away, each time.
  const reasons: string[] = [];
  let again: ReturnType<typeof accessRetry> | undefined;
  const socket = new HocuspocusProviderWebsocket({
    url: `ws://127.0.0.1:${server.address.port}`,
    // Reconnect quickly (the retry library wants delay >= minDelay).
    delay: 50,
    minDelay: 50,
  });
  const provider = new HocuspocusProvider({
    websocketProvider: socket,
    name: PAGE,
    document: doc,
    token: () => current,
    onSynced: () => {
      synced = true;
    },
    onAuthenticated: () => again?.authenticated(),
    onAuthenticationFailed: ({ reason }) => {
      denied = true;
      reasons.push(reason);
      again?.denied(reason);
    },
    onClose: ({ event }) => {
      closes.push(event.code);
    },
  });
  if (retry) {
    again = accessRetry(provider, {
      delay: () => 50,
      connected: () => socket.status === WebSocketStatus.Connected,
    });
    cleanup.push(() => again?.stop());
  }
  provider.attach();
  cleanup.push(() => {
    provider.destroy();
    socket.destroy();
    doc.destroy();
  });
  if (firstToken > 0) {
    await waitFor(() => synced && provider.isAuthenticated, "the first sync");
  } else {
    await waitFor(() => denied, "the provider to be turned away");
  }

  const nodes = doc.getMap("nodes");
  const accepted = (key: string) => applied.some((state) => key in state);
  const session = () =>
    (server.hocuspocus.documents.get(PAGE)?.getConnections()[0]?.context as CollabContext)?.session;
  return {
    clock,
    // Moves the hooks' clock just past the first token's expiry and grace.
    expireFirstToken: () => {
      clock.now = firstExpired;
    },
    server,
    provider,
    nodes,
    closes,
    accepted,
    session,
    access,
    getDocumentAccess,
    denied: () => denied,
    reasons,
    lookups: () => lookups,
    synced: () => synced,
    setToken: (next: string) => {
      current = next;
    },
  };
}

describe("collab sessions end with their token", () => {
  it("refuses a write after the token expired, closes the socket, and lets a fresh token back in", async () => {
    const { expireFirstToken, nodes, closes, accepted, setToken } = await setup();
    nodes.set("before", 1);
    await waitFor(() => accepted("before"), "the write before expiry");

    expireFirstToken();
    nodes.set("after", 1);
    await waitFor(() => closes.includes(TOKEN_EXPIRED.code), "the socket to close");
    expect(accepted("after")).toBe(false);

    // The provider reconnects on its own; with a renewed token it is let in
    // again and its pending edit goes through.
    setToken(await token(3600));
    await waitFor(() => accepted("after"), "the write after reconnecting");
  });

  it("keeps the connection open while the token sync renews the session", async () => {
    const { expireFirstToken, provider, nodes, closes, accepted, session, setToken } =
      await setup();
    const first = session()?.expiresAt ?? 0;
    expect(first).toBeGreaterThan(Date.now());

    const renewed = await token(3600);
    setToken(renewed);
    await provider.sendToken();
    await waitFor(() => (session()?.expiresAt ?? 0) > first, "the session to be extended");

    expireFirstToken(); // past the first token, not the renewed one
    nodes.set("renewed", 1);
    await waitFor(() => accepted("renewed"), "the write with the renewed session");
    expect(closes).toEqual([]);
  });

  it("closes an idle connection whose token expired", async () => {
    const { clock, expireFirstToken, server, closes } = await setup();
    expect(closeExpiredSessions(server.hocuspocus, { now: clock.now, graceMs: GRACE })).toBe(0);

    expireFirstToken();
    expect(closeExpiredSessions(server.hocuspocus, { now: clock.now, graceMs: GRACE })).toBe(1);
    await waitFor(() => closes.includes(TOKEN_EXPIRED.code), "the socket to close");
  });

  // The REST API closes the sockets right away and tells the other instances
  // over Redis; a message lost there is made up for by the periodic check.
  it("closes a connection whose access went without a word at the next access check", async () => {
    const { server, access, getDocumentAccess, nodes, closes, accepted, denied } = await setup();
    expect(await recheckAccess(server.hocuspocus, { getDocumentAccess })).toBe(0);
    nodes.set("member", 1);
    await waitFor(() => accepted("member"), "a write while a member");

    access.current = null;
    expect(await recheckAccess(server.hocuspocus, { getDocumentAccess })).toBe(1);
    await waitFor(() => closes.includes(ACCESS_CHANGED.code), "the socket to close");
    // It reconnects and is turned away; nothing it writes gets in.
    await waitFor(denied, "the provider to be turned away");
    nodes.set("removed", 1);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(accepted("removed")).toBe(false);
  });

  // While the database fails, a connection keeps going for a while (its
  // access was confirmed lately), then has to authenticate again.
  it("closes a connection whose access cannot be confirmed for too long; it gets back in once the database answers", async () => {
    // A token for an hour: longer than the access may go unconfirmed.
    const { server, clock, access, getDocumentAccess, provider, nodes, closes, accepted, denied } =
      await setup(3600);
    const check = () =>
      recheckAccess(server.hocuspocus, { getDocumentAccess, now: () => clock.now, warn: () => {} });
    access.down = true;
    clock.now += ACCESS_STALE_MS - 1;
    expect(await check()).toBe(0);
    nodes.set("during", 1);
    await waitFor(() => accepted("during"), "a write while the database fails");

    clock.now += 1;
    expect(await check()).toBe(1);
    await waitFor(() => closes.includes(ACCESS_UNVERIFIED.code), "the socket to close");
    // It reconnects, and is turned away while the database fails.
    await waitFor(denied, "the provider to be turned away");
    nodes.set("offline", 1);

    // Back: the next renewed token lets it in again (useCollabDoc).
    access.down = false;
    await provider.sendToken();
    provider.startSync();
    await waitFor(() => provider.isAuthenticated, "the provider back in");
    await waitFor(() => accepted("offline"), "the edit made meanwhile");
  });

  // Round 3 follow-up: the provider was let back in only with the next
  // renewed token (about five minutes): useCollabDoc now authenticates again
  // by itself, later each time (access-retry.ts).
  it("gets back in by itself shortly after the database answers again", async () => {
    const { server, clock, access, getDocumentAccess, provider, nodes, closes, accepted, reasons } =
      await setup(3600, { retry: true });
    access.down = true;
    clock.now += ACCESS_STALE_MS;
    const check = () =>
      recheckAccess(server.hocuspocus, { getDocumentAccess, now: () => clock.now, warn: () => {} });
    expect(await check()).toBe(1);
    await waitFor(() => closes.includes(ACCESS_UNVERIFIED.code), "the socket to close");
    // Turned away again and again while the database fails.
    const unverified = () => reasons.filter((reason) => reason === ACCESS_UNVERIFIED.reason);
    await waitFor(() => unverified().length >= 3, "the provider to try again");
    expect(provider.isAuthenticated).toBe(false);
    nodes.set("offline", 1);

    access.down = false;
    await waitFor(() => provider.isAuthenticated, "the provider back in", 1000);
    await waitFor(() => accepted("offline"), "the edit made meanwhile");
  });

  it("does not try again when it is refused", async () => {
    const { server, access, getDocumentAccess, closes, reasons, lookups } = await setup(3600, {
      retry: true,
    });
    access.current = null;
    expect(await recheckAccess(server.hocuspocus, { getDocumentAccess })).toBe(1);
    await waitFor(() => closes.includes(ACCESS_CHANGED.code), "the socket to close");
    await waitFor(() => reasons.length > 0, "the provider to be turned away");
    expect(reasons).toEqual([ACCESS_CHANGED.reason]);
    const asked = lookups();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(lookups()).toBe(asked);
  });

  // What useCollabDoc does when a renewed token arrives after the provider was
  // turned away (it reconnected with a token that had just expired).
  it("lets a provider turned away with an expired token back in on the same socket", async () => {
    const { provider, nodes, accepted, synced, closes, setToken } = await setup(-10);
    nodes.set("offline", 1);
    expect(provider.isAuthenticated).toBe(false);

    setToken(await token(3600));
    await provider.sendToken();
    provider.startSync();
    await waitFor(() => synced() && provider.isAuthenticated, "the sync after renewal");
    await waitFor(() => accepted("offline"), "the edit made while turned away");
    expect(closes).toEqual([]);
  });
});
