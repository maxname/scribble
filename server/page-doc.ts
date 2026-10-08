import * as Y from "yjs";
import type { RawNode } from "../shared/preview.ts";

// Page documents as plain data and back (layout as in src/canvas/doc.ts:
// `nodes` maps ids to flat field maps, `order` is the z-order).

// The nodes in z-order, each with its id. Nodes missing from `order`
// (concurrent edits) come last, as the canvas draws them.
export function documentNodes(doc: Y.Doc): RawNode[] {
  const nodes = doc.getMap<Y.Map<unknown>>("nodes");
  const seen = new Set<string>();
  const raw: RawNode[] = [];
  const add = (id: string) => {
    const node = nodes.get(id);
    if (!seen.has(id) && node instanceof Y.Map) {
      seen.add(id);
      raw.push({ ...(node.toJSON() as RawNode), id });
    }
  };
  for (const id of doc.getArray<string>("order").toArray()) add(id);
  for (const id of nodes.keys()) add(id);
  return raw;
}

export function stateNodes(state: Uint8Array): RawNode[] {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    return documentNodes(doc);
  } finally {
    doc.destroy();
  }
}

// A page document holding these nodes (in this z-order), encoded.
export function nodesState(nodes: readonly RawNode[]): Uint8Array {
  const doc = new Y.Doc();
  try {
    doc.transact(() => {
      const map = doc.getMap<Y.Map<unknown>>("nodes");
      const order = doc.getArray<string>("order");
      for (const { id, ...fields } of nodes) {
        const node = new Y.Map<unknown>();
        for (const [key, value] of Object.entries(fields)) {
          if (value !== undefined) node.set(key, value);
        }
        map.set(String(id), node);
        order.push([String(id)]);
      }
    });
    return Y.encodeStateAsUpdate(doc);
  } finally {
    doc.destroy();
  }
}
