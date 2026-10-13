// Who else is in the project (awareness of the `project:<id>` document):
// each client publishes `{ user, pageId, agent? }` (agent: what the editor's
// agent asked from this tab is doing, `{ pageId, label }`); pure helpers
// group them.

export interface PresenceUser {
  id: string;
  name: string;
  email?: string;
}

export interface Peer {
  user: PresenceUser;
  pageId: string | null;
}

// An agent at work, on behalf of `owner` (mine too).
export interface AgentPeer {
  owner: PresenceUser;
  pageId: string | null;
  // «готовит правки».
  label: string;
  mine: boolean;
}

export interface Presence {
  // On the page I am looking at.
  here: Peer[];
  // In the project, on another page.
  elsewhere: Peer[];
  // Agents at work, the ones on my page first.
  agents: AgentPeer[];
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
  const agents = new Map<string, AgentPeer>();
  for (const state of states.values()) {
    const peer = parsePeer(state);
    const agent = (state as { agent?: unknown }).agent;
    if (!peer || !agent || typeof agent !== "object") continue;
    const { pageId: at, label } = agent as { pageId?: unknown; label?: unknown };
    if (typeof label !== "string") continue;
    const where = typeof at === "string" ? at : null;
    agents.set(`${peer.user.id}:${where}`, {
      owner: peer.user,
      pageId: where,
      label: label.slice(0, 60),
      mine: peer.user.id === myUserId,
    });
  }
  return {
    here: peers.filter((peer) => pageId !== null && peer.pageId === pageId),
    elsewhere: peers.filter((peer) => pageId === null || peer.pageId !== pageId),
    agents: [...agents.values()].sort(
      (a, b) => Number(b.pageId === pageId) - Number(a.pageId === pageId),
    ),
  };
}
