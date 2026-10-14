import type * as Y from "yjs";
import { create } from "zustand";
import type { CanvasEditor } from "./editor";

// Whether the open page takes edits now: "view" — read-only for me;
// "offline" — not synced yet, or the connection dropped.
export type PageAccess = "edit" | "view" | "offline";

// The page canvas currently open, for panels outside it (the sidebar's page
// outline): its document, its editor and the selection. The document stays
// the source of truth — readers derive what they show from it.
interface ActivePage {
  pageId: string | null;
  doc: Y.Doc | null;
  editor: CanvasEditor | null;
  access: PageAccess;
  selectedIds: readonly string[];
  set(patch: Partial<Omit<ActivePage, "set">>): void;
}

export const useActivePage = create<ActivePage>()((set) => ({
  pageId: null,
  doc: null,
  editor: null,
  access: "offline",
  selectedIds: [],
  set: (patch) => set(patch),
}));
