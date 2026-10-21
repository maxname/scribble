import { describe, expect, it } from "vitest";
import { constrainOverlay } from "./overlay-placement";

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
