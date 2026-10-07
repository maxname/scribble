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
});
