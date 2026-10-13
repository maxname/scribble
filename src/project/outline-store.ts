import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

// Pages whose folding is remembered (the most recently changed ones).
const MAX_PAGES = 100;

interface OutlineState {
  // Unfolded frames and groups in «Структура страницы», per page (everything
  // starts folded).
  open: Record<string, string[]>;
  // Sidebar sections the user folded or unfolded, by name.
  sections: Record<string, boolean>;
  setOpen(pageId: string, ids: readonly string[]): void;
  setSection(name: string, open: boolean): void;
}

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

function sanitize(value: unknown): Pick<OutlineState, "open" | "sections"> {
  const { open, sections } = (value ?? {}) as { open?: unknown; sections?: unknown };
  return {
    open: Object.fromEntries(
      Object.entries(typeof open === "object" && open !== null ? open : {}).filter(([, ids]) =>
        isStrings(ids),
      ),
    ),
    sections: Object.fromEntries(
      Object.entries(typeof sections === "object" && sections !== null ? sections : {}).filter(
        ([, on]) => typeof on === "boolean",
      ),
    ),
  };
}

// How the sidebar's outline and sections were left, in this browser.
export const useOutline = create<OutlineState>()(
  persist(
    (set) => ({
      open: {},
      sections: {},
      setOpen: (pageId, ids) =>
        set((state) => {
          // Re-inserted last, so the oldest pages drop off first.
          const { [pageId]: _, ...rest } = state.open;
          const entries = Object.entries(rest);
          if (ids.length > 0) entries.push([pageId, [...ids]]);
          return { open: Object.fromEntries(entries.slice(-MAX_PAGES)) };
        }),
      setSection: (name, open) =>
        set((state) => ({ sections: { ...state.sections, [name]: open } })),
    }),
    {
      name: "scribble-outline",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ open, sections }) => ({ open, sections }),
      merge: (persisted, current) => ({ ...current, ...sanitize(persisted) }),
    },
  ),
);

const NONE: readonly string[] = [];
export const useOpenLayers = (pageId: string | null) =>
  useOutline((state) => (pageId ? (state.open[pageId] ?? NONE) : NONE));

// Props for a sidebar section's Collapsible: unfolded until folded.
export function useSection(name: string) {
  const open = useOutline((state) => state.sections[name] ?? true);
  const setSection = useOutline((state) => state.setSection);
  return { open, onOpenChange: (next: boolean) => setSection(name, next) };
}
