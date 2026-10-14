import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { DEFAULT_EXPORT_SCALE, type ExportScale, isExportScale } from "./export-size";

interface ExportPrefs {
  // PNG export's scale: the canvas' «PNG» (and ⇧⌘E) and the project's
  // pictures alike.
  scale: ExportScale;
  setScale(scale: ExportScale): void;
}

// How pictures are exported, in this browser.
export const useExportPrefs = create<ExportPrefs>()(
  persist(
    (set) => ({
      scale: DEFAULT_EXPORT_SCALE,
      setScale: (scale) => set({ scale }),
    }),
    {
      name: "scribble-export",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ scale }) => ({ scale }),
      merge: (persisted, current) => {
        const { scale } = (persisted ?? {}) as { scale?: unknown };
        return { ...current, scale: isExportScale(scale) ? scale : current.scale };
      },
    },
  ),
);
