import { describe, expect, it } from "vitest";
import {
  closeAllTabs,
  closeOtherTabs,
  closeTab,
  EMPTY,
  forgetProject,
  HOME,
  nextAfterClose,
  openTab,
  projectPath,
  RECENTS_MAX,
  sanitize,
  type TabsState,
  tabPath,
  updateTab,
} from "./model";

function withTabs(...ids: string[]): TabsState {
  return ids.reduce(
    (state, id, i) => openTab(state, { projectId: id, title: id.toUpperCase() }, i),
    EMPTY,
  );
}

describe("openTab", () => {
  it("appends new tabs and records recents newest first", () => {
    const state = withTabs("a", "b");
    expect(state.tabs.map((t) => t.projectId)).toEqual(["a", "b"]);
    expect(state.recents.map((r) => r.projectId)).toEqual(["b", "a"]);
  });

  it("focuses an existing tab instead of duplicating it", () => {
    const state = openTab(withTabs("a", "b"), { projectId: "a" }, 10);
    expect(state.tabs.map((t) => t.projectId)).toEqual(["a", "b"]);
    expect(state.recents.map((r) => r.projectId)).toEqual(["a", "b"]);
  });

  it("keeps the known title and page unless new ones are given", () => {
    let state = openTab(EMPTY, { projectId: "a", title: "Alpha", pageId: "p1" }, 0);
    state = openTab(state, { projectId: "a" }, 1);
    expect(state.tabs[0]).toEqual({ projectId: "a", title: "Alpha", pageId: "p1" });
    state = openTab(state, { projectId: "a", pageId: "p2", title: "Alpha 2" }, 2);
    expect(state.tabs[0]).toEqual({ projectId: "a", title: "Alpha 2", pageId: "p2" });
  });

  it("caps recents", () => {
    const ids = Array.from({ length: RECENTS_MAX + 3 }, (_, i) => `p${i}`);
    expect(withTabs(...ids).recents).toHaveLength(RECENTS_MAX);
  });
});

describe("updateTab", () => {
  it("updates the tab and the recent entry title", () => {
    const state = updateTab(withTabs("a"), "a", { title: "Renamed", pageId: "p9" });
    expect(state.tabs[0]).toEqual({ projectId: "a", title: "Renamed", pageId: "p9" });
    expect(state.recents[0]?.title).toBe("Renamed");
  });
});

describe("closing tabs", () => {
  it("closes one, others or all, keeping recents", () => {
    const state = withTabs("a", "b", "c");
    expect(closeTab(state, "b").tabs.map((t) => t.projectId)).toEqual(["a", "c"]);
    expect(closeOtherTabs(state, "b").tabs.map((t) => t.projectId)).toEqual(["b"]);
    expect(closeAllTabs(state).tabs).toEqual([]);
    expect(closeAllTabs(state).recents).toHaveLength(3);
  });

  it("forgets a project everywhere", () => {
    const state = forgetProject(withTabs("a", "b"), "a");
    expect(state.tabs.map((t) => t.projectId)).toEqual(["b"]);
    expect(state.recents.map((r) => r.projectId)).toEqual(["b"]);
  });
});

describe("nextAfterClose", () => {
  const { tabs } = withTabs("a", "b", "c");

  it("keeps the active tab when closing another one", () => {
    expect(nextAfterClose(tabs, "a", "c")).toBe("c");
    expect(nextAfterClose(tabs, "a", HOME)).toBe(HOME);
  });

  it("moves to the right neighbour, then the left one, then Home", () => {
    expect(nextAfterClose(tabs, "b", "b")).toBe("c");
    expect(nextAfterClose(tabs, "c", "c")).toBe("b");
    expect(nextAfterClose(withTabs("a").tabs, "a", "a")).toBe(HOME);
  });
});

describe("paths", () => {
  it("builds project and page paths", () => {
    expect(projectPath("a")).toBe("/projects/a");
    expect(projectPath("a", "p1")).toBe("/projects/a/pages/p1");
    const state = openTab(EMPTY, { projectId: "a", pageId: "p1" }, 0);
    expect(tabPath(state.tabs, "a")).toBe("/projects/a/pages/p1");
    expect(tabPath(state.tabs, HOME)).toBe("/");
  });
});

describe("sanitize", () => {
  it("keeps valid state", () => {
    const state = withTabs("a", "b");
    expect(sanitize(state)).toEqual(state);
  });

  it.each([null, "x", 1, { tabs: "x" }])("falls back to empty for %j", (value) => {
    expect(sanitize(value)).toEqual(EMPTY);
  });

  it("drops malformed and duplicate entries", () => {
    expect(
      sanitize({
        tabs: [
          { projectId: "a", title: "A", pageId: null },
          { projectId: "a", title: "dup", pageId: null },
          { projectId: "", title: "x", pageId: null },
          { projectId: "b", title: 3, pageId: null },
          null,
        ],
        recents: [{ projectId: "a", title: "A", openedAt: "yesterday" }],
      }),
    ).toEqual({ tabs: [{ projectId: "a", title: "A", pageId: null }], recents: [] });
  });
});
