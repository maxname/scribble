import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import {
  closeAllTabs,
  closeOtherTabs,
  closeTab,
  EMPTY,
  forgetProject,
  type OpenInput,
  openTab,
  sanitize,
  type TabsState,
  updateTab,
} from "./model";

interface TabsActions {
  open(input: OpenInput): void;
  update(projectId: string, patch: { title?: string; pageId?: string | null }): void;
  close(projectId: string): void;
  closeOthers(projectId: string): void;
  closeAll(): void;
  forget(projectId: string): void;
}

export type TabsStore = TabsState & TabsActions;

// Open tabs and recents, persisted per user in localStorage. Hydration is
// manual (see useTabsPersistence) so one user's tabs never show for another.
export const useTabs = create<TabsStore>()(
  persist(
    (set) => ({
      ...EMPTY,
      open: (input) => set((state) => openTab(state, input, Date.now())),
      update: (projectId, patch) => set((state) => updateTab(state, projectId, patch)),
      close: (projectId) => set((state) => closeTab(state, projectId)),
      closeOthers: (projectId) => set((state) => closeOtherTabs(state, projectId)),
      closeAll: () => set((state) => closeAllTabs(state)),
      forget: (projectId) => set((state) => forgetProject(state, projectId)),
    }),
    {
      name: "scribble-tabs",
      version: 1,
      skipHydration: true,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ tabs, recents }) => ({ tabs, recents }),
      merge: (persisted, current) => ({ ...current, ...sanitize(persisted) }),
    },
  ),
);

export function storageKeyFor(userId: string): string {
  return `scribble-tabs:${userId}`;
}

// Points persistence at the signed-in user's slot and loads it. No reset
// beforehand: persist writes every state change to the *current* key, so
// resetting first would wipe the previous user's saved tabs. rehydrate()
// replaces the state anyway (merge -> sanitize yields EMPTY for a new user).
export async function hydrateTabsFor(userId: string): Promise<void> {
  useTabs.persist.setOptions({ name: storageKeyFor(userId) });
  await useTabs.persist.rehydrate();
}
