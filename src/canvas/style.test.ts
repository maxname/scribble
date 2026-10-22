import { nodeStyleSchema } from "@shared/schemas";
import { describe, expect, it } from "vitest";
import {
  BUILT_IN_PRESETS,
  colorToCss,
  DEFAULT_STYLE,
  isColor,
  normalizeHex,
  PALETTE,
  PALETTE_GRID,
  parseStyleObject,
  presetFamily,
  resolveColor,
  resolveGradientEnd,
  resolveTextColor,
  textColorCss,
} from "./style";

describe("colors", () => {
  it("inverts only the theme colors in dark mode", () => {
    expect(resolveColor("ink", false)).toBe(0x28211d);
    expect(resolveColor("ink", true)).toBe(0xece6e3);
    expect(resolveColor("paper", true)).toBe(0x140f0c);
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

  it("orders the popover's palette fills, borders, deep tones", () => {
    expect(PALETTE_GRID).toHaveLength(PALETTE.length);
    expect(new Set(PALETTE_GRID)).toEqual(new Set(PALETTE.map((swatch) => swatch.value)));
    expect([PALETTE_GRID[0], PALETTE_GRID[2], PALETTE_GRID[8], PALETTE_GRID[16]]).toEqual([
      "paper",
      "#e6eefb",
      "#57504b",
      "ink",
    ]);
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
      strokeWidth: 0.5,
      radius: 64,
      fillStyle: "dots",
      endArrow: "triangle",
    });
  });
});

describe("gradients", () => {
  it("uses the explicit end color, or derives one that contrasts with the fill", () => {
    const light = { ...DEFAULT_STYLE, fillColor: "#dae8fc", fillStyle: "gradient" as const };
    expect(resolveGradientEnd({ ...light, gradientColor: "#7ea6e0" }, false)).toBe(0x7ea6e0);
    // A light fill deepens…
    expect(resolveGradientEnd(light, false)).toBeLessThan(0xdae8fc);
    // …a dark one fades towards white.
    expect(resolveGradientEnd({ ...light, fillColor: "#333333" }, false)).toBeGreaterThan(0x333333);
  });

  it("parses gradient fields defensively", () => {
    expect(parseStyleObject({ gradientColor: "auto", gradientDirection: "east" })).toMatchObject({
      gradientColor: "auto",
      gradientDirection: "east",
    });
    expect(parseStyleObject({ gradientColor: "blue", gradientDirection: "up" })).toMatchObject({
      gradientColor: "auto",
      gradientDirection: "south",
    });
  });
});

describe("presets", () => {
  it("provides solid and gradient variants that set stroke and fill together", () => {
    expect(BUILT_IN_PRESETS).toHaveLength(16);
    expect(new Set(BUILT_IN_PRESETS.map((preset) => preset.id)).size).toBe(16);
    for (const preset of BUILT_IN_PRESETS) {
      expect(preset.style.strokeColor).toBeDefined();
      expect(preset.style.fillColor).toBeDefined();
      // Applied on top of any style, a preset yields a style the API accepts.
      expect(nodeStyleSchema.safeParse({ ...DEFAULT_STYLE, ...preset.style }).success).toBe(true);
    }
  });

  it("keeps the client defaults valid for the API schema", () => {
    expect(nodeStyleSchema.safeParse(DEFAULT_STYLE).success).toBe(true);
  });
});

describe("resolveTextColor", () => {
  const pastel = { ...DEFAULT_STYLE, fillStyle: "solid" as const, fillColor: "#eaf2fd" };

  it("keeps default text readable on light fills in both themes", () => {
    expect(resolveTextColor(pastel, false)).toBe(0x28211d);
    expect(resolveTextColor(pastel, true)).toBe(0x28211d);
    expect(resolveTextColor({ ...pastel, fillColor: "#333333" }, false)).toBe(0xece6e3);
  });

  it("follows the theme without a fill and respects explicit colors", () => {
    expect(resolveTextColor(DEFAULT_STYLE, true)).toBe(0xece6e3);
    expect(resolveTextColor({ ...pastel, textColor: "#b85450" }, true)).toBe(0xb85450);
  });

  it("gives the field editing a label its colour in print colours, alpha kept", () => {
    expect(textColorCss({ ...DEFAULT_STYLE, textColor: "#28211d40" })).toBe("#28211d40");
    expect(textColorCss({ ...DEFAULT_STYLE, textColor: "#b85450" })).toBe("#b85450");
    // «ink» by contrast with an opaque fill, never the dark theme's.
    expect(textColorCss(DEFAULT_STYLE)).toBe("#28211d");
    expect(textColorCss({ ...pastel, fillColor: "#333333" })).toBe("#ece6e3");
  });
});

describe("icon style", () => {
  it("defaults to 24px from the bottom-right corner and drops bad values", () => {
    expect(parseStyleObject({})).toMatchObject({ iconSize: 24, iconCorner: "bottom-right" });
    expect(parseStyleObject({ iconSize: 16, iconCorner: "top-left" })).toMatchObject({
      iconSize: 16,
      iconCorner: "top-left",
    });
    // Any whole size from 12 to 64 (the icon's own settings).
    expect(parseStyleObject({ iconSize: 20 })).toMatchObject({ iconSize: 20 });
    expect(parseStyleObject({ iconSize: 20.5, iconCorner: "middle" })).toMatchObject({
      iconSize: 24,
      iconCorner: "bottom-right",
    });
    expect(parseStyleObject({ iconSize: 80 })).toMatchObject({ iconSize: 24 });
  });

  it("accepts presets with or without icon settings", () => {
    const { iconSize: _s, iconCorner: _c, ...older } = DEFAULT_STYLE;
    expect(nodeStyleSchema.safeParse(older).success).toBe(true);
    expect(nodeStyleSchema.safeParse(DEFAULT_STYLE).success).toBe(true);
    expect(nodeStyleSchema.safeParse({ ...DEFAULT_STYLE, iconSize: 20 }).success).toBe(true);
    expect(nodeStyleSchema.safeParse({ ...DEFAULT_STYLE, iconSize: 8 }).success).toBe(false);
  });
});

describe("translucent colours", () => {
  it("reads, writes and normalizes #rrggbbaa", async () => {
    const { colorAlpha, withAlpha, normalizeHex, resolveColor, isColor } = await import("./style");
    expect(isColor("#1e3a6e80")).toBe(true);
    expect(colorAlpha("#1e3a6e80")).toBeCloseTo(128 / 255);
    expect(colorAlpha("#1e3a6e")).toBe(1);
    expect(colorAlpha("ink")).toBe(1);
    expect(resolveColor("#1e3a6e80", false)).toBe(0x1e3a6e);
    expect(withAlpha("#1e3a6e", 0.5)).toBe("#1e3a6e80");
    expect(withAlpha("#1e3a6e40", 1)).toBe("#1e3a6e");
    expect(normalizeHex("1E3A6E80")).toBe("#1e3a6e80");
  });
});

describe("presetFamily", () => {
  it("names a block by its border's preset hue", () => {
    expect(presetFamily({ strokeColor: "#7FA0DA" })?.name).toBe("Голубой");
    expect(presetFamily({ strokeColor: "#6fb08c" })?.id).toBe("solid-green");
    expect(presetFamily({ strokeColor: "#123456" })).toBeNull();
  });
});
