import { describe, expect, it, vi } from "vitest";
import { clampWindow, WINDOW_BOTTOM } from "./window-box";

// The outline store (imported with window-box) persists to localStorage;
// none here (Node warns when its own is touched without a file).
vi.hoisted(() => {
  Object.defineProperty(globalThis, "localStorage", { value: undefined, configurable: true });
});

const box = { width: 340, right: 16, top: 12 };

describe("clampWindow", () => {
  it("keeps the window as it is where it fits", () => {
    expect(clampWindow(box, { width: 952, height: 800 })).toEqual(box);
  });

  it("keeps the window's width within its limits", () => {
    expect(clampWindow({ ...box, width: 120 }, { width: 952, height: 800 }).width).toBe(300);
    expect(clampWindow({ ...box, width: 900 }, { width: 952, height: 800 }).width).toBe(560);
  });

  it("moves a window dragged off the canvas back inside", () => {
    const area = { width: 600, height: 700 };
    const next = clampWindow({ width: 340, right: 500, top: 900 }, area);
    expect(next.right + next.width).toBeLessThanOrEqual(area.width);
    expect(next.top).toBeLessThanOrEqual(area.height - WINDOW_BOTTOM);
  });

  it("gets narrower than its minimum on a narrow canvas, and inside it", () => {
    for (const width of [300, 200, 141]) {
      const next = clampWindow(box, { width, height: 800 });
      expect(next.width).toBeLessThanOrEqual(width - 16);
      expect(next.right + next.width).toBeLessThanOrEqual(width);
      expect(next.right).toBeGreaterThanOrEqual(0);
    }
  });

  it("widens back to its minimum when the canvas does", () => {
    const narrow = clampWindow(box, { width: 200, height: 800 });
    expect(clampWindow(narrow, { width: 900, height: 800 }).width).toBe(300);
  });
});
