import { describe, expect, it } from "vitest";
import { plusHintAt } from "./plus-hint";

const hint = { width: 300, height: 26 };
const view = { width: 1200, height: 800 };
const plus = { x: 600, y: 400 };

describe("plusHintAt", () => {
  it("puts the hint off the hovered «+» diagonally, out from the block", () => {
    // Its corner on the disc's bounding box (radius 10), as in the design's 3.3.
    expect(plusHintAt(plus, "right", 10, hint, view)).toEqual({ x: 610, y: 364 });
    expect(plusHintAt(plus, "left", 10, hint, view)).toEqual({ x: 290, y: 364 });
    expect(plusHintAt(plus, "top", 10, hint, view)).toEqual({ x: 610, y: 364 });
    expect(plusHintAt(plus, "bottom", 10, hint, view)).toEqual({ x: 610, y: 410 });
  });

  it("keeps it inside the canvas", () => {
    expect(plusHintAt({ x: 1150, y: 400 }, "right", 10, hint, view).x).toBe(892);
    expect(plusHintAt({ x: 40, y: 400 }, "left", 10, hint, view).x).toBe(8);
    expect(plusHintAt({ x: 600, y: 20 }, "top", 10, hint, view).y).toBe(8);
    expect(plusHintAt({ x: 600, y: 790 }, "bottom", 10, hint, view).y).toBe(766);
  });
});
