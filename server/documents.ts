// Yjs document names: `page:<uuid>` holds a page canvas, `component:<uuid>` a
// component master. Anything else is rejected by the collab server.
import { isUuid } from "../shared/schemas.ts";

// Lowercase only: Postgres renders uuids in lowercase, and one canonical form
// keeps `documents.name` unique per page/component.
export { isUuid };

export type DocumentKind = "page" | "component";

export interface DocumentRef {
  kind: DocumentKind;
  id: string;
}

const DOCUMENT_NAME = /^(page|component):(.+)$/;

export function parseDocumentName(name: string): DocumentRef | null {
  const match = DOCUMENT_NAME.exec(name);
  if (!match) {
    return null;
  }
  const [, kind, id] = match as unknown as [string, DocumentKind, string];
  return isUuid(id) ? { kind, id } : null;
}

export function formatDocumentName(kind: DocumentKind, id: string): string {
  return `${kind}:${id}`;
}
