import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { PROJECT_FILTERS, PROJECT_SORTS, type ProjectFilter, type ProjectSort } from "./filter";

export const VIEWS = ["grid", "list"] as const;
export type ProjectView = (typeof VIEWS)[number];

interface HomePrefs {
  view: ProjectView;
  filter: ProjectFilter;
  sort: ProjectSort;
  set(patch: Partial<Pick<HomePrefs, "view" | "filter" | "sort">>): void;
}

const pick = <T extends string>(allowed: readonly T[], value: unknown, fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

// How the Home tab lists projects; a per-browser convenience.
export const useHomePrefs = create<HomePrefs>()(
  persist(
    (set) => ({
      view: "grid",
      filter: "all",
      sort: "updated",
      set: (patch) => set(patch),
    }),
    {
      name: "scribble-home-prefs",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ view, filter, sort }) => ({ view, filter, sort }),
      merge: (persisted, current) => {
        const value = (persisted ?? {}) as Partial<HomePrefs>;
        return {
          ...current,
          view: pick(VIEWS, value.view, current.view),
          filter: pick(PROJECT_FILTERS, value.filter, current.filter),
          sort: pick(PROJECT_SORTS, value.sort, current.sort),
        };
      },
    },
  ),
);
