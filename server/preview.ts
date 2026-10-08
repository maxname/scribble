import type * as Y from "yjs";
import { buildPagePreview, type PagePreview } from "../shared/preview.ts";
import { documentNodes, stateNodes } from "./page-doc.ts";

// The thumbnail of a page document.
export function documentPreview(doc: Y.Doc): PagePreview {
  return buildPagePreview(documentNodes(doc));
}

export function statePreview(state: Uint8Array): PagePreview {
  return buildPagePreview(stateNodes(state));
}
