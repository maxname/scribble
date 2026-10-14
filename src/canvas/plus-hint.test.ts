import { describe, expect, it } from "vitest";
import { plusHintAt } from "./plus-hint";

const hint = { width: 300, height: 26 };
const view = { width: 1200, height: 800 };
const plus = { x: 600, y: 400 };

describe("plusHintAt", () => {
  it("puts the hint beside the hovered «+», out from the block", () => {
    // Disc radius 10 + gap 8 = 18 from the «+» centre.
    expect(plusHintAt(plus, "right", 10, hint, view)).toEqual({ x: 618, y: 387 });
    expect(plusHintAt(plus, "left", 10, hint, view)).toEqual({ x: 282, y: 387 });
    expect(plusHintAt(plus, "top", 10, hint, view)).toEqual({ x: 450, y: 356 });
    expect(plusHintAt(plus, "bottom", 10, hint, view)).toEqual({ x: 450, y: 418 });
  });

  it("keeps it inside the canvas", () => {
    expect(plusHintAt({ x: 1150, y: 400 }, "right", 10, hint, view).x).toBe(892);
    expect(plusHintAt({ x: 40, y: 400 }, "bottom", 10, hint, view).x).toBe(8);
    expect(plusHintAt({ x: 600, y: 20 }, "top", 10, hint, view).y).toBe(8);
    expect(plusHintAt({ x: 600, y: 790 }, "bottom", 10, hint, view).y).toBe(766);
  });
});
