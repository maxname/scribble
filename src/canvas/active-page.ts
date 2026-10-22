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
  // A sheet's legend or stamp picked on its own (layers.ts sheetPartRow).
  sheetPart: string | null;
  // The diagram being edited in its own mode and what is picked in it (an
  // item, a participant or a map's node): the outline shows its structure.
  diagram: { id: string; picked: string | null } | null;
  set(patch: Partial<Omit<ActivePage, "set">>): void;
}

export const useActivePage = create<ActivePage>()((set) => ({
  pageId: null,
  doc: null,
  editor: null,
  access: "offline",
  selectedIds: [],
  sheetPart: null,
  diagram: null,
  set: (patch) => set(patch),
}));
