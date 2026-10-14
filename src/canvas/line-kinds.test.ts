import { describe, expect, it } from "vitest";
import { LINE_KIND_INFO, LINE_KINDS, lineKindOf } from "./line-kinds";
import { offsetPolyline } from "./outline";
import { DEFAULT_STYLE } from "./style";

describe("lineKindOf", () => {
  it("reads each kind back from the style it sets", () => {
    for (const kind of LINE_KINDS) {
      expect(lineKindOf({ ...DEFAULT_STYLE, ...LINE_KIND_INFO[kind].style })).toBe(kind);
    }
  });

  it("gives no kind to a plain line or an odd style", () => {
    expect(lineKindOf({ ...DEFAULT_STYLE, startArrow: "none", endArrow: "none" })).toBeNull();
    expect(lineKindOf({ ...DEFAULT_STYLE, strokeStyle: "dashdot", endArrow: "arrow" })).toBeNull();
  });
});

describe("offsetPolyline", () => {
  it("moves a bent path aside, mitring its corner", () => {
    const rail = offsetPolyline(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      2,
      false,
    );
    const rounded = rail.map((p) => ({
      x: Math.round(p.x * 100) / 100,
      y: Math.round(p.y * 100) / 100,
    }));
    expect(rounded).toEqual([
      { x: 0, y: 2 },
      { x: 8, y: 2 },
      { x: 8, y: 10 },
    ]);
  });
});
