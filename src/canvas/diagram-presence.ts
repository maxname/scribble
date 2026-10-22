// Page awareness is ephemeral; editing a diagram never locks it to one user.
export interface DiagramPeer {
  id: string;
  name: string;
  color: string;
}

export function diagramPeers(
  states: ReadonlyMap<number, unknown>,
  diagramId: string | null,
  ownUserId: string | null,
): DiagramPeer[] {
  if (!diagramId) return [];
  const peers = new Map<string, DiagramPeer>();
  for (const state of states.values()) {
    if (!state || typeof state !== "object") continue;
    const { editingDiagram, user } = state as Record<string, unknown>;
    if (editingDiagram !== diagramId || !user || typeof user !== "object") continue;
    const { id, name, color } = user as Record<string, unknown>;
    if (typeof id !== "string" || typeof name !== "string" || id === ownUserId) continue;
    peers.set(id, {
      id: id.slice(0, 100),
      name: name.slice(0, 100),
      color: typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? color : "#57504b",
    });
  }
  return [...peers.values()].sort((a, b) => a.name.localeCompare(b.name, "ru"));
}
