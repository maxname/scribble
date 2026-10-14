import { seededRandom } from "@shared/testing";
import { describe, expect, it } from "vitest";
import type { StyledLine, StyledShape } from "./connectors";
import { crossings, JUMP_CLEAR, JUMP_FADE, lineGaps } from "./jumps";
import { DEFAULT_STYLE } from "./style";

const line = (id: string, patch: Partial<StyledLine>): StyledLine => ({
  id,
  type: "line",
  x1: 0,
  y1: 0,
  x2: 0,
  y2: 0,
  style: DEFAULT_STYLE,
  text: "",
  ...patch,
});

const horizontal = line("h", { x1: 0, y1: 50, x2: 200, y2: 50 });
const vertical = line("v", { x1: 100, y1: 0, x2: 100, y2: 200 });

describe("lineGaps", () => {
  it("breaks the lower line where the upper one crosses it", () => {
    const gaps = lineGaps([horizontal, vertical]);
    expect(gaps.get("h")).toEqual([
      {
        point: { x: 100, y: 50 },
        clear: DEFAULT_STYLE.strokeWidth / 2 + JUMP_CLEAR,
        half: DEFAULT_STYLE.strokeWidth / 2 + JUMP_CLEAR + JUMP_FADE,
      },
    ]);
    expect(gaps.has("v")).toBe(false);
  });

  it("follows z-order", () => {
    const gaps = lineGaps([vertical, horizontal]);
    expect(gaps.get("v")?.[0]?.point).toEqual({ x: 100, y: 50 });
    expect(gaps.has("h")).toBe(false);
  });

  it("sizes the gap by the crossing line's width", () => {
    const thick = { ...vertical, style: { ...DEFAULT_STYLE, strokeWidth: 6 } };
    expect(lineGaps([horizontal, thick]).get("h")?.[0]).toMatchObject({
      clear: 3 + JUMP_CLEAR,
      half: 3 + JUMP_CLEAR + JUMP_FADE,
    });
  });

  it("ignores crossings near a line's ends and lines that only touch", () => {
    const nearEnd = line("e", { x1: 2, y1: 0, x2: 2, y2: 100 });
    const touching = line("t", { x1: 150, y1: 50, x2: 150, y2: 120 });
    expect(lineGaps([horizontal, nearEnd, touching]).has("h")).toBe(false);
  });

  it("ignores shapes and lines running along each other", () => {
    const rect: StyledShape = {
      id: "r",
      type: "rect",
      x: 90,
      y: 0,
      width: 20,
      height: 200,
      style: DEFAULT_STYLE,
      text: "",
    };
    const overlap = line("o", { x1: 50, y1: 50, x2: 300, y2: 50 });
    expect(lineGaps([horizontal, rect, overlap]).size).toBe(0);
  });

  it("finds every crossing of bent lines", () => {
    const zigzag = line("z", {
      x1: 50,
      y1: 0,
      x2: 150,
      y2: 0,
      points: [
        { x: 50, y: 100 },
        { x: 150, y: 100 },
      ],
    });
    expect(
      crossings(
        [
          { x: 0, y: 50 },
          { x: 200, y: 50 },
        ],
        [
          { x: 50, y: 0 },
          { x: 50, y: 100 },
          { x: 150, y: 100 },
          { x: 150, y: 0 },
        ],
      ),
    ).toEqual([
      { x: 50, y: 50 },
      { x: 150, y: 50 },
    ]);
    expect(lineGaps([horizontal, zigzag]).get("h")).toHaveLength(2);
  });

  it("finds the same gaps as comparing every pair of lines", () => {
    const next = seededRandom(11);
    const coord = (span: number) => Math.round(next() * span) * 16;
    for (const span of [20, 60, 400]) {
      // Straight, bent and right-angled lines on a grid (exact crossings,
      // shared tracks, touching ends), some long, varied widths.
      const lines = Array.from({ length: 160 }, (_, i) => {
        const x1 = coord(span);
        const y1 = coord(span);
        const long = next() < 0.05 ? 20 : 1;
        const x2 = x1 + (coord(12) - 96) * long;
        const y2 = y1 + (coord(12) - 96) * long;
        const kind = next();
        const points =
          kind < 0.4
            ? []
            : kind < 0.8
              ? [
                  { x: (x1 + x2) / 2, y: y1 },
                  { x: (x1 + x2) / 2, y: y2 },
                ]
              : [{ x: coord(span), y: coord(span) }];
        return line(`l${i}`, {
          x1,
          y1,
          x2,
          y2,
          points,
          style: { ...DEFAULT_STYLE, strokeWidth: 1 + Math.floor(next() * 4) },
        });
      });
      const expected = new Map<string, unknown[]>();
      lines.forEach((lower, i) => {
        const found = lines
          .slice(i + 1)
          .flatMap((upper) => lineGaps([lower, upper]).get(lower.id) ?? []);
        if (found.length > 0) expected.set(lower.id, found);
      });
      expect(expected.size).toBeGreaterThan(10);
      expect(lineGaps(lines)).toEqual(expected);
    }
  });

  // Every pair's gaps on their own, in z-order (what `lineGaps` must match).
  const pairwise = (lines: readonly StyledLine[]) => {
    const expected = new Map<string, unknown[]>();
    lines.forEach((lower, i) => {
      const found = lines
        .slice(i + 1)
        .flatMap((upper) => lineGaps([lower, upper]).get(lower.id) ?? []);
      if (found.length > 0) expected.set(lower.id, found);
    });
    return expected;
  };

  it("finds the same gaps among long lines whose extents all overlap", () => {
    const next = seededRandom(5);
    // Long, almost parallel lines across one band (every extent meets every
    // other, the index can rule nothing out), a few crossing the others,
    // and short ones scattered in and round the band.
    const lines = Array.from({ length: 240 }, (_, i) => {
      if (i % 3 === 0) {
        const x = Math.round(next() * 5000);
        const y = Math.round(next() * 400) - 100;
        return line(`s${i}`, { x1: x, y1: y, x2: x + 48, y2: y + 96 });
      }
      const tilt = i % 20 === 1 ? -150 : 100;
      return line(`l${i}`, {
        x1: 0,
        y1: i * 0.25,
        x2: 5000,
        y2: tilt + i * 0.25,
        points: i % 7 === 0 ? [{ x: 2500, y: 40 + i * 0.25 }] : [],
      });
    });
    const expected = pairwise(lines);
    expect(expected.size).toBeGreaterThan(10);
    expect(lineGaps(lines)).toEqual(expected);
  });
});
