import { describe, expect, it } from "vitest";
import { EXPORT_MAX_SIDE, exportOutput, formatPixels, isExportScale } from "./export-size";

describe("exportOutput", () => {
  it("multiplies whole world px by the scale", () => {
    const box = { x: 0, y: 0, width: 1600, height: 900 };
    expect(exportOutput(box, 1)).toMatchObject({ width: 1600, height: 900, reduced: false });
    expect(exportOutput(box, 2)).toMatchObject({ width: 3200, height: 1800, reduced: false });
    expect(exportOutput(box, 3)).toMatchObject({ width: 4800, height: 2700, reduced: false });
  });

  it("starts on an output pixel and covers the content to its right and bottom edges", () => {
    const out = exportOutput({ x: 10.25, y: -3.4, width: 100.5, height: 50.2 }, 2);
    expect(out.frame.x).toBe(10);
    expect(out.frame.y).toBe(-3.5);
    // 10 → 110.75 and −3.5 → 46.8, rounded out to whole world px.
    expect(out.frame).toMatchObject({ width: 101, height: 51 });
    expect(out.frame.x + out.frame.width).toBeGreaterThanOrEqual(110.75);
    expect(out.frame.y + out.frame.height).toBeGreaterThanOrEqual(46.8);
    expect(out).toMatchObject({ width: 202, height: 102, resolution: 2 });
  });

  it("keeps thirds on output pixels at 3×", () => {
    const out = exportOutput({ x: 1 / 3 + 0.1, y: 0, width: 10, height: 10 }, 3);
    expect(out.frame.x * 3).toBeCloseTo(1);
    expect(out.frame.x + out.frame.width).toBeGreaterThanOrEqual(10 + 1 / 3 + 0.1);
    expect(out.width).toBe(out.frame.width * 3);
  });

  it("reduces a picture longer than the limit to it", () => {
    const out = exportOutput({ x: 0, y: 0, width: 6000, height: 1000 }, 2);
    expect(out.reduced).toBe(true);
    expect(out.width).toBeLessThanOrEqual(EXPORT_MAX_SIDE);
    expect(out.width).toBeGreaterThan(EXPORT_MAX_SIDE - 3);
    expect(out.resolution).toBeLessThan(2);
    expect(out.height).toBe(Math.round(out.frame.height * out.resolution));
  });

  it("stays within the limit when the content does not start on a pixel", () => {
    for (const x of [0.3, 0.7, 12.49, -7.81]) {
      const out = exportOutput({ x, y: x, width: 10000.6, height: 3000.2 }, 3);
      expect(Math.max(out.width, out.height)).toBeLessThanOrEqual(EXPORT_MAX_SIDE);
      expect(out.frame.x + out.frame.width).toBeGreaterThanOrEqual(x + 10000.6 - 1e-6);
    }
  });

  it("is not reduced at the limit exactly", () => {
    expect(exportOutput({ x: 0, y: 0, width: 4096, height: 100 }, 2)).toMatchObject({
      width: 8192,
      reduced: false,
    });
  });

  it("gives a tiny picture at least a pixel", () => {
    expect(exportOutput({ x: 5, y: 5, width: 0, height: 0 }, 1)).toMatchObject({
      width: 1,
      height: 1,
    });
  });
});

describe("export scale", () => {
  it("knows 1×, 2× and 3×", () => {
    expect([1, 2, 3].every(isExportScale)).toBe(true);
    expect(isExportScale(4)).toBe(false);
    expect(isExportScale("2")).toBe(false);
  });

  it("formats the size", () => {
    expect(formatPixels({ width: 3200, height: 1800 })).toBe("3200 × 1800 px");
  });
});
