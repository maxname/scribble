import { describe, expect, it } from "vitest";
import { canvasPrefsOf, DEFAULT_CANVAS_PREFS, parseCanvasPrefs } from "./canvas-prefs";

describe("canvas preferences", () => {
  it("default to dots, snapping and guides", () => {
    expect(DEFAULT_CANVAS_PREFS).toEqual({ background: "dots", snap: true, guides: true });
    expect(parseCanvasPrefs(null)).toEqual(DEFAULT_CANVAS_PREFS);
  });

  it("keep what reads, and the default for the rest", () => {
    expect(parseCanvasPrefs({ background: "grid", snap: false, guides: false })).toEqual({
      background: "grid",
      snap: false,
      guides: false,
    });
    expect(parseCanvasPrefs({ background: "stripes", snap: "no", guides: false })).toEqual({
      background: "dots",
      snap: true,
      guides: false,
    });
  });

  it("hand the editor the preferences alone", () => {
    const state = { background: "none" as const, snap: true, guides: false, set: () => {} };
    expect(canvasPrefsOf(state)).toEqual({ background: "none", snap: true, guides: false });
  });
});
