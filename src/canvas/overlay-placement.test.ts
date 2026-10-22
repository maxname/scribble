import { describe, expect, it } from "vitest";
import { BAR_GAP, barAbove, constrainOverlay, FRAME_BAR_GAP } from "./overlay-placement";

describe("selection overlays", () => {
  const size = { width: 280, height: 36 };
  const canvas = { width: 512, height: 600 };

  it("keeps the preferred position when every action fits", () => {
    expect(constrainOverlay({ x: 80, y: 120 }, size, canvas)).toEqual({ x: 80, y: 120 });
  });

  it("keeps actions reachable when a selection is panned beyond either edge", () => {
    expect(constrainOverlay({ x: 450, y: 610 }, size, canvas)).toEqual({ x: 224, y: 556 });
    expect(constrainOverlay({ x: -120, y: -90 }, size, canvas)).toEqual({ x: 8, y: 8 });
  });
});

describe("barAbove", () => {
  const box = { x: 100, y: 200, width: 300, height: 200 };

  it("puts a bar over the selection's top-left", () => {
    expect(barAbove(box, 34)).toEqual({ x: 100, y: 200 - 34 - BAR_GAP });
  });

  it("puts a frame's bar over its name, clear of it", () => {
    // The name's words start 19 px above the frame.
    expect(barAbove(box, 34, 181)).toEqual({ x: 100, y: 181 - 34 - FRAME_BAR_GAP });
  });
});
