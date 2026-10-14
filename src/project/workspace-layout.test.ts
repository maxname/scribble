import { describe, expect, it } from "vitest";
import {
  CANVAS_MIN,
  MIN_WINDOW,
  PROPERTIES_WIDTH,
  togglePanel,
  type WorkspaceInput,
  workspaceLayout,
} from "./workspace-layout";

const editor = (width: number, patch: Partial<WorkspaceInput> = {}): WorkspaceInput => ({
  width,
  sidebar: { wanted: true, forced: false, width: 240 },
  properties: { wanted: true, forced: false, available: true },
  ...patch,
});

describe("workspaceLayout", () => {
  it("shows everything in a wide window", () => {
    const layout = workspaceLayout(editor(1440));
    expect(layout.sidebar).toMatchObject({ shown: true, width: 240 });
    expect(layout.properties).toMatchObject({ shown: true, mode: "docked" });
    expect(layout.canvas).toBe(1440 - 240 - 1 - PROPERTIES_WIDTH);
    expect(layout.narrow).toBe(false);
  });

  it("keeps both panels at 1024 px with the canvas above its minimum", () => {
    const layout = workspaceLayout(editor(1024));
    expect(layout.sidebar.shown).toBe(true);
    expect(layout.properties.mode).toBe("docked");
    expect(layout.canvas).toBeGreaterThanOrEqual(CANVAS_MIN);
  });

  it("narrows a wide sidebar while the canvas needs the room", () => {
    const layout = workspaceLayout(
      editor(1024, { sidebar: { wanted: true, forced: false, width: 420 } }),
    );
    expect(layout.sidebar.shown).toBe(true);
    expect(layout.sidebar.width).toBe(1024 - PROPERTIES_WIDTH - 1 - CANVAS_MIN);
    expect(layout.canvas).toBe(CANVAS_MIN);
  });

  it("folds the sidebar at 768 px and docks the properties panel", () => {
    const layout = workspaceLayout(editor(768));
    expect(layout.sidebar).toMatchObject({ shown: false, fits: false });
    expect(layout.properties).toMatchObject({ shown: true, mode: "docked" });
    expect(layout.canvas).toBe(768 - 1 - PROPERTIES_WIDTH);
    expect(layout.canvas).toBeGreaterThanOrEqual(CANVAS_MIN);
  });

  it("keeps a viewer's sidebar at 768 px (no properties panel)", () => {
    const layout = workspaceLayout(
      editor(768, { properties: { wanted: true, forced: false, available: false } }),
    );
    expect(layout.sidebar.shown).toBe(true);
    expect(layout.properties.shown).toBe(false);
    expect(layout.canvas).toBeGreaterThanOrEqual(CANVAS_MIN);
  });

  it("floats the properties panel over the canvas when the sidebar is opened by hand", () => {
    const layout = workspaceLayout(
      editor(768, { sidebar: { wanted: true, forced: true, width: 240 } }),
    );
    expect(layout.sidebar.shown).toBe(true);
    expect(layout.properties).toMatchObject({ shown: true, mode: "overlay" });
    expect(layout.canvas).toBe(768 - 240 - 1);
  });

  it("folds the properties panel under 768 px unless opened by hand, then floats it", () => {
    const narrow = workspaceLayout(editor(390));
    expect(narrow.narrow).toBe(true);
    expect(narrow.sidebar.shown).toBe(false);
    expect(narrow.properties.shown).toBe(false);
    expect(narrow.canvas).toBe(389);
    const opened = workspaceLayout(
      editor(390, { properties: { wanted: true, forced: true, available: true } }),
    );
    expect(opened.properties).toMatchObject({ shown: true, mode: "overlay" });
    expect(opened.canvas).toBe(389);
  });

  it("respects a hidden panel wherever it would fit", () => {
    const layout = workspaceLayout(
      editor(1440, {
        sidebar: { wanted: false, forced: false, width: 240 },
        properties: { wanted: false, forced: false, available: true },
      }),
    );
    expect(layout.sidebar.shown).toBe(false);
    expect(layout.properties.shown).toBe(false);
    expect(layout.canvas).toBe(1439);
  });

  it("lets the sidebar take the room the hidden properties panel leaves", () => {
    const layout = workspaceLayout(
      editor(MIN_WINDOW, { properties: { wanted: false, forced: false, available: true } }),
    );
    expect(layout.sidebar.shown).toBe(true);
  });

  it("never asks the canvas for more than the window leaves it", () => {
    const layout = workspaceLayout(
      editor(600, { sidebar: { wanted: true, forced: true, width: 240 } }),
    );
    expect(layout.canvasMin).toBeLessThanOrEqual(600 - 1 - 180);
  });
});

describe("togglePanel", () => {
  it("hides a panel that fits for good", () => {
    expect(togglePanel({ wanted: true, forced: false }, true, true)).toEqual({
      wanted: false,
      forced: false,
    });
  });

  it("folds a panel opened by hand back, keeping the choice", () => {
    expect(togglePanel({ wanted: true, forced: true }, true, false)).toEqual({
      wanted: true,
      forced: false,
    });
  });

  it("opens a folded panel by hand where it does not fit", () => {
    expect(togglePanel({ wanted: true, forced: false }, false, false)).toEqual({
      wanted: true,
      forced: true,
    });
  });

  it("shows a hidden panel for good where it fits", () => {
    expect(togglePanel({ wanted: false, forced: false }, false, true)).toEqual({
      wanted: true,
      forced: false,
    });
  });
});
