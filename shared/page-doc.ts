// Page documents as plain data and back (the layout of src/canvas/doc.ts:
// `nodes` maps ids to flat field maps, `order` is the z-order), for what
// handles pages away from the canvas: the server (server/page-doc.ts), the
// .scribble file, the clipboard.
import * as Y from "yjs";
import { META, migratePage, PAGE_SCHEMA, SCHEMA_KEY } from "./page-schema.ts";
import type { RawNode } from "./preview.ts";

// The nodes in z-order, each with its id. An id the z-order lists twice
// (replicas that added the same node at once) counts once, where it comes
// first; nodes missing from the order (concurrent edits) come last, as the
// canvas draws them.
export function pageNodes(doc: Y.Doc): RawNode[] {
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

// A page document holding these nodes (in this z-order) as they are, marked
// as following `schema` (theirs; 0 leaves it unmarked, as documents were
// before schemas). An id given twice is one node, the last one given.
export function pageDoc(nodes: readonly RawNode[], schema = PAGE_SCHEMA): Y.Doc {
  const doc = new Y.Doc();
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
    if (schema > 0) doc.getMap(META).set(SCHEMA_KEY, schema);
  });
  return doc;
}

// Nodes that follow `schema` as PAGE_SCHEMA has them: converted in a
// document of their own (migratePage), or as they are when they follow it
// already (or a newer one — the caller decides what to do with those).
export function migrateNodes(nodes: readonly RawNode[], schema: number): RawNode[] {
  if (schema >= PAGE_SCHEMA) return [...nodes];
  const doc = pageDoc(nodes, schema);
  try {
    migratePage(doc, { scratch: true });
    return pageNodes(doc);
  } finally {
    doc.destroy();
  }
}
