// Who else is in the project (awareness of the `project:<id>` document):
// each client publishes `{ user, pageId }`; pure helpers group them.

export interface PresenceUser {
  id: string;
  name: string;
  email?: string;
}

export interface Peer {
  user: PresenceUser;
  pageId: string | null;
}

export interface Presence {
  // On the page I am looking at.
  here: Peer[];
  // In the project, on another page.
  elsewhere: Peer[];
}

function parsePeer(state: unknown): Peer | null {
  if (!state || typeof state !== "object") return null;
  const { user, pageId } = state as { user?: unknown; pageId?: unknown };
  if (!user || typeof user !== "object") return null;
  const { id, name, email } = user as Record<string, unknown>;
  if (typeof id !== "string" || typeof name !== "string") return null;
  return {
    user: { id, name, ...(typeof email === "string" ? { email } : {}) },
    pageId: typeof pageId === "string" ? pageId : null,
  };
}

// Other users only (my other tabs too are left out), one entry per user —
// preferring a tab on my page — sorted by name.
export function groupPresence(
  states: ReadonlyMap<number, unknown>,
  myUserId: string,
  pageId: string | null,
): Presence {
  const byUser = new Map<string, Peer>();
  for (const state of states.values()) {
    const peer = parsePeer(state);
    if (!peer || peer.user.id === myUserId) continue;
    const known = byUser.get(peer.user.id);
    if (!known || (known.pageId !== pageId && peer.pageId === pageId)) {
      byUser.set(peer.user.id, peer);
    }
  }
  const peers = [...byUser.values()].sort((a, b) => a.user.name.localeCompare(b.user.name, "ru"));
  return {
    here: peers.filter((peer) => pageId !== null && peer.pageId === pageId),
    elsewhere: peers.filter((peer) => pageId === null || peer.pageId !== pageId),
  };
}
