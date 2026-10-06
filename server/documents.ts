// Yjs document names: `page:<uuid>` holds a page canvas, `component:<uuid>` a
// component master. Anything else is rejected by the collab server.

export type DocumentKind = "page" | "component";

export interface DocumentRef {
  kind: DocumentKind;
  id: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DOCUMENT_NAME = /^(page|component):(.+)$/;

// Lowercase only: Postgres renders uuids in lowercase, and one canonical form
// keeps `documents.name` unique per page/component.
export function isUuid(value: string): boolean {
  return UUID.test(value);
}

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
