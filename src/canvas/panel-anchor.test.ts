import { describe, expect, it } from "vitest";
import { besidePanel } from "./panel-anchor";

describe("besidePanel", () => {
  const field = { left: 1285, right: 1428, top: 440, bottom: 472 };
  it("is the panel's left edge, as tall as the field", () => {
    expect(besidePanel(field, { left: 1193, right: 1440, top: 92, bottom: 900 })).toEqual({
      left: 1193,
      right: 1193,
      top: 440,
      bottom: 472,
    });
  });
  it("is the field itself outside the panel", () => {
    expect(besidePanel(field, null)).toBe(field);
  });
});
