import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Camera } from "@/canvas/viewport";

// Pages whose folding is remembered (the most recently changed ones).
const MAX_PAGES = 100;

interface OutlineState {
  // Unfolded frames and groups in «Структура страницы», per page (everything
  // starts folded).
  open: Record<string, string[]>;
  // Sidebar sections the user folded or unfolded, by name.
  sections: Record<string, boolean>;
  // Where each page's canvas was left (pan and zoom).
  views: Record<string, Camera>;
  // The project sidebar's width (px) and whether it is hidden.
  sidebar: { width: number; hidden: boolean };
  // What the canvas' right panel shows.
  panel: RightPanel;
  setOpen(pageId: string, ids: readonly string[]): void;
  setSection(name: string, open: boolean): void;
  setView(pageId: string, camera: Camera): void;
  setSidebar(patch: Partial<OutlineState["sidebar"]>): void;
  setPanel(panel: RightPanel): void;
}

export type RightPanel = "properties" | "agent";

export const SIDEBAR_WIDTH = { default: 240, min: 180, max: 420 };
const DEFAULT_SIDEBAR = { width: SIDEBAR_WIDTH.default, hidden: false };

const isCamera = (value: unknown): value is Camera => {
  const { x, y, zoom } = (value ?? {}) as Partial<Camera>;
  return [x, y, zoom].every((n) => typeof n === "number" && Number.isFinite(n)) && (zoom ?? 0) > 0;
};

// Re-inserted last, so the oldest pages drop off first.
function remember<T>(map: Record<string, T>, key: string, value: T | null): Record<string, T> {
  const { [key]: _, ...rest } = map;
  const entries = Object.entries(rest);
  if (value !== null) entries.push([key, value]);
  return Object.fromEntries(entries.slice(-MAX_PAGES));
}

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const entriesOf = (value: unknown) =>
  Object.entries(typeof value === "object" && value !== null ? value : {});

function sanitize(
  value: unknown,
): Pick<OutlineState, "open" | "sections" | "views" | "sidebar" | "panel"> {
  const { open, sections, views, sidebar, panel } = (value ?? {}) as Record<string, unknown>;
  const { width, hidden } = (sidebar ?? {}) as { width?: unknown; hidden?: unknown };
  return {
    panel: panel === "agent" ? "agent" : "properties",
    views: Object.fromEntries(entriesOf(views).filter(([, camera]) => isCamera(camera))),
    sidebar: {
      width:
        typeof width === "number" && width >= SIDEBAR_WIDTH.min && width <= SIDEBAR_WIDTH.max
          ? width
          : SIDEBAR_WIDTH.default,
      hidden: hidden === true,
    },
    open: Object.fromEntries(entriesOf(open).filter(([, ids]) => isStrings(ids))),
    sections: Object.fromEntries(entriesOf(sections).filter(([, on]) => typeof on === "boolean")),
  };
}

// How the project workspace was left, in this browser: the sidebar (its
// width, sections and outline folding) and each page's view.
export const useOutline = create<OutlineState>()(
  persist(
    (set) => ({
      open: {},
      sections: {},
      views: {},
      sidebar: DEFAULT_SIDEBAR,
      panel: "properties",
      setPanel: (panel) => set({ panel }),
      setOpen: (pageId, ids) =>
        set((state) => ({ open: remember(state.open, pageId, ids.length > 0 ? [...ids] : null) })),
      setView: (pageId, camera) =>
        set((state) => ({ views: remember(state.views, pageId, camera) })),
      setSidebar: (patch) => set((state) => ({ sidebar: { ...state.sidebar, ...patch } })),
      setSection: (name, open) =>
        set((state) => ({ sections: { ...state.sections, [name]: open } })),
    }),
    {
      name: "scribble-outline",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ open, sections, views, sidebar, panel }) => ({
        open,
        sections,
        views,
        sidebar,
        panel,
      }),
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
