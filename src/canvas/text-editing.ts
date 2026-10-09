import { create } from "zustand";

// The paragraphs under the caret while a block's text is edited, shared by
// the text toolbar (which knows them) and the properties panel (whose
// «Отступ после абзаца» field edits them). Null when no block text is being
// edited, or the caret is in the last paragraph (nothing comes after it).
interface ParagraphState {
  // Their space after (world px); null when they differ.
  value: number | null;
  // Which paragraph, for the field's note («Абзац 2 из 3»).
  index: number;
  count: number;
  apply(after: number): void;
}

export const useParagraphState = create<{
  paragraph: ParagraphState | null;
  set(paragraph: ParagraphState | null): void;
}>()((set) => ({
  paragraph: null,
  set: (paragraph) => set({ paragraph }),
}));
