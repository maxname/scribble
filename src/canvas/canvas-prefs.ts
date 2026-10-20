import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

// The canvas as the user likes it (the page panel's «Холст»): what is behind
// the sheets — dots, a line grid or nothing (CanvasEditor.paintBackground) —,
// whether drawing, moving and resizing snap to the 16 px grid, and whether
// blocks being dragged line up with their neighbours (guides.ts). Personal,
// in this browser: it changes nothing on the page or in print.
export type CanvasBackground = "dots" | "grid" | "none";

export interface CanvasPrefs {
  background: CanvasBackground;
  snap: boolean;
  guides: boolean;
}

export const DEFAULT_CANVAS_PREFS: CanvasPrefs = { background: "dots", snap: true, guides: true };

const BACKGROUNDS: readonly CanvasBackground[] = ["dots", "grid", "none"];

// Stored preferences from untrusted data (what does not read keeps its default).
export function parseCanvasPrefs(value: unknown): CanvasPrefs {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return {
    background: BACKGROUNDS.includes(raw.background as CanvasBackground)
      ? (raw.background as CanvasBackground)
      : DEFAULT_CANVAS_PREFS.background,
    snap: typeof raw.snap === "boolean" ? raw.snap : DEFAULT_CANVAS_PREFS.snap,
    guides: typeof raw.guides === "boolean" ? raw.guides : DEFAULT_CANVAS_PREFS.guides,
  };
}

interface CanvasPrefsState extends CanvasPrefs {
  set(patch: Partial<CanvasPrefs>): void;
}

export const useCanvasPrefs = create<CanvasPrefsState>()(
  persist(
    (set) => ({
      ...DEFAULT_CANVAS_PREFS,
      set: (patch) => set(patch),
    }),
    {
      name: "scribble-canvas",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ background, snap, guides }) => ({ background, snap, guides }),
      merge: (persisted, current) => ({ ...current, ...parseCanvasPrefs(persisted) }),
    },
  ),
);

// The preferences alone (what the editor takes).
export const canvasPrefsOf = ({ background, snap, guides }: CanvasPrefs): CanvasPrefs => ({
  background,
  snap,
  guides,
});
