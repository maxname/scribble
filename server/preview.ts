import type * as Y from "yjs";
import { buildPagePreview, type PagePreview } from "../shared/preview.ts";
import { documentNodes, migratedNodes } from "./page-doc.ts";

// The thumbnail of an open page document (converted when it was loaded).
export function documentPreview(doc: Y.Doc): PagePreview {
  return buildPagePreview(documentNodes(doc));
}

// The thumbnail of a stored page document, read converted (migratedNodes).
export function statePreview(state: Uint8Array): PagePreview {
  return buildPagePreview(migratedNodes(state));
}
