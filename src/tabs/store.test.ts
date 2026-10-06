import { beforeEach, describe, expect, it, vi } from "vitest";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    clear: () => data.clear(),
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
  };
}

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
  vi.resetModules();
});

describe("tabs store persistence", () => {
  it("keeps each user's tabs separate", async () => {
    const { useTabs, hydrateTabsFor, storageKeyFor } = await import("./store");

    await hydrateTabsFor("alice");
    useTabs.getState().open({ projectId: "p1", title: "Alice's" });
    expect(localStorage.getItem(storageKeyFor("alice"))).toContain("p1");

    await hydrateTabsFor("bob");
    expect(useTabs.getState().tabs).toEqual([]);
    useTabs.getState().open({ projectId: "p2", title: "Bob's" });

    await hydrateTabsFor("alice");
    expect(useTabs.getState().tabs.map((tab) => tab.projectId)).toEqual(["p1"]);
  });

  it("ignores corrupted persisted state", async () => {
    const { useTabs, hydrateTabsFor, storageKeyFor } = await import("./store");
    localStorage.setItem(
      storageKeyFor("carol"),
      JSON.stringify({ state: { tabs: [{ nope: true }], recents: "x" }, version: 1 }),
    );
    await hydrateTabsFor("carol");
    expect(useTabs.getState().tabs).toEqual([]);
    expect(useTabs.getState().recents).toEqual([]);
  });
});
