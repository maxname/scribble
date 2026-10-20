import * as Y from "yjs";
import { pageDoc, pageNodes } from "../shared/page-doc.ts";
import { migratePage, PAGE_SCHEMA, pageSchema } from "../shared/page-schema.ts";
import type { RawNode } from "../shared/preview.ts";

// Page documents as plain data and back (shared/page-doc.ts; layout as in
// src/canvas/doc.ts: `nodes` maps ids to flat field maps, `order` is the
// z-order).

// The nodes in z-order, each with its id, as the document holds them (an
// open page was converted when it was loaded: server/collab.ts).
export const documentNodes = pageNodes;

// The nodes of a stored page document as stored, not converted: for tests
// and for what converts them itself. Readers use `migratedNodes`.
export function stateNodes(state: Uint8Array): RawNode[] {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    return pageNodes(doc);
  } finally {
    doc.destroy();
  }
}

// A stored page document read as this version of scribble has pages: a
// copy converted in memory (migratePage) — never stored from here (the
// server stores a page converted when it loads it) — with the schema it
// follows then (PAGE_SCHEMA, or a newer one it was saved with: read as it
// is). For the export, the agent and thumbnails.
export function migratedPage(state: Uint8Array): { schema: number; nodes: RawNode[] } {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    migratePage(doc, { scratch: true });
    return { schema: pageSchema(doc), nodes: pageNodes(doc) };
  } finally {
    doc.destroy();
  }
}

export function migratedNodes(state: Uint8Array): RawNode[] {
  return migratedPage(state).nodes;
}

// A page document holding these nodes (in this z-order), encoded, marked as
// following `schema` (theirs: PAGE_SCHEMA unless said otherwise).
export function nodesState(nodes: readonly RawNode[], schema = PAGE_SCHEMA): Uint8Array {
  const doc = pageDoc(nodes, schema);
  try {
    return Y.encodeStateAsUpdate(doc);
  } finally {
    doc.destroy();
  }
}
