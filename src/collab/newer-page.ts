import { isNewerPage, META } from "@shared/page-schema";
import type * as Y from "yjs";

// A page saved by a newer scribble than this tab's (its schema is past
// PAGE_SCHEMA: shared/page-schema.ts): this tab may misread it, and what it
// would write follows a model that version no longer reads. Such a page is
// opened read-only (useCollabDoc) and never written in the background
// (openPageDoc).
export const NEWER_PAGE = "Страница сохранена более новой версией scribble — обновите страницу";

// Calls `changed` with whether the page is newer each time that changes: its
// schema comes with the first sync, and rises when a newer server converts
// it (after a deploy, when the tab connects again). Returns a stop.
export function watchNewerPage(doc: Y.Doc, changed: (newer: boolean) => void): () => void {
  let newer = isNewerPage(doc);
  if (newer) changed(true);
  const meta = doc.getMap(META);
  const check = () => {
    const now = isNewerPage(doc);
    if (now === newer) return;
    newer = now;
    changed(now);
  };
  meta.observe(check);
  return () => meta.unobserve(check);
}
