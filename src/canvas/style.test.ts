import { describe, expect, it } from "vitest";
import {
  colorToCss,
  DEFAULT_STYLE,
  isColor,
  normalizeHex,
  PALETTE,
  parseStyleObject,
  resolveColor,
} from "./style";

describe("colors", () => {
  it("inverts only the theme colors in dark mode", () => {
    expect(resolveColor("ink", false)).toBe(0x000000);
    expect(resolveColor("ink", true)).toBe(0xfafafa);
    expect(resolveColor("paper", true)).toBe(0x09090b);
    expect(resolveColor("#3b82f6", true)).toBe(0x3b82f6);
    expect(colorToCss("#3B82F6", false)).toBe("#3b82f6");
  });

  it("accepts tokens and #rrggbb only", () => {
    expect(isColor("ink")).toBe(true);
    expect(isColor("#A0b1C2")).toBe(true);
    expect(isColor("red")).toBe(false);
    expect(isColor("#fff")).toBe(false);
    expect(PALETTE.every((swatch) => isColor(swatch.value))).toBe(true);
  });

  it("normalizes typed hex input", () => {
    expect(normalizeHex(" 3B82F6 ")).toBe("#3b82f6");
    expect(normalizeHex("#38f")).toBe("#3388ff");
    expect(normalizeHex("#12345")).toBeNull();
    expect(normalizeHex("zzz")).toBeNull();
  });
});

describe("parseStyleObject", () => {
  it("fills in defaults and clamps numbers", () => {
    expect(parseStyleObject(null)).toEqual(DEFAULT_STYLE);
    expect(
      parseStyleObject({
        strokeWidth: 0,
        radius: 1000,
        strokeStyle: "wavy",
        fillStyle: "dots",
        shadow: "yes",
        endArrow: "triangle",
      }),
    ).toEqual({
      ...DEFAULT_STYLE,
      strokeWidth: 1,
      radius: 64,
      fillStyle: "dots",
      endArrow: "triangle",
    });
  });
});
