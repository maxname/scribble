import * as Y from "yjs";
import { buildPagePreview, type PagePreview, type RawNode } from "../shared/preview.ts";

// The thumbnail of a page document (layout as in src/canvas/doc.ts: `nodes`
// maps ids to flat field maps, `order` is the z-order).
export function documentPreview(doc: Y.Doc): PagePreview {
  const nodes = doc.getMap<Y.Map<unknown>>("nodes");
  const order = doc.getArray<string>("order").toArray();
  const raw: RawNode[] = [];
  for (const id of order) {
    const node = nodes.get(id);
    if (node instanceof Y.Map) {
      raw.push({ ...(node.toJSON() as RawNode), id });
    }
  }
  return buildPagePreview(raw);
}

export function statePreview(state: Uint8Array): PagePreview {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    return documentPreview(doc);
  } finally {
    doc.destroy();
  }
}
