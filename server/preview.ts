import type * as Y from "yjs";
import { type StoredPageBlocks, storedPageBlocks } from "../shared/page-blocks.ts";
import { type StoredPageDiagrams, storedPageDiagrams } from "../shared/page-diagrams.ts";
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

// The referable blocks of an open page document (shared/page-blocks.ts),
// stored with it like its thumbnail.
export function documentBlocks(doc: Y.Doc): StoredPageBlocks {
  return storedPageBlocks(documentNodes(doc));
}

// The referable blocks of a stored page document, read converted.
export function stateBlocks(state: Uint8Array): StoredPageBlocks {
  return storedPageBlocks(migratedNodes(state));
}

// The diagrams of an open page document (shared/page-diagrams.ts: the
// project's templates), stored with it like its block index.
export function documentDiagrams(doc: Y.Doc): StoredPageDiagrams {
  return storedPageDiagrams(documentNodes(doc));
}

// The diagrams of a stored page document, read converted.
export function stateDiagrams(state: Uint8Array): StoredPageDiagrams {
  return storedPageDiagrams(migratedNodes(state));
}
