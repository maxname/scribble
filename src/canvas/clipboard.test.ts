import { describe, expect, it } from "vitest";
import { clipboardText, parseClipboard, placeCopies, serializeNodes } from "./clipboard";
import type { StyledNode } from "./doc";
import { DEFAULT_STYLE } from "./style";

const box: StyledNode = {
  id: "a",
  type: "rect",
  x: 32,
  y: 48,
  width: 96,
  height: 64,
  style: { ...DEFAULT_STYLE, fillStyle: "solid", fillColor: "#eaf2fd" },
  text: "API",
};
const line: StyledNode = {
  id: "b",
  type: "line",
  x1: 0,
  y1: 0,
  x2: 64,
  y2: 0,
  style: DEFAULT_STYLE,
  text: "",
};
const viewport = { x: 0, y: 0, width: 800, height: 600 };

describe("clipboard payload", () => {
  it("round-trips nodes without their ids", () => {
    const data = serializeNodes([box, line]);
    expect(data).not.toContain('"id"');
    const withoutId = ({ id: _id, ...node }: StyledNode) => node;
    expect(parseClipboard(data).map(withoutId)).toEqual([box, line].map(withoutId));
  });

  it("ignores foreign or malformed data", () => {
    expect(parseClipboard("hello")).toEqual([]);
    expect(parseClipboard(JSON.stringify({ nodes: [] }))).toEqual([]);
    expect(
      parseClipboard(JSON.stringify({ scribble: 1, nodes: [{ type: "rect", x: 0 }, 5, null] })),
    ).toEqual([]);
  });

  it("exposes labels as plain text", () => {
    expect(clipboardText([box, line, { ...box, text: "DB" }])).toBe("API\nDB");
  });
});

describe("placeCopies", () => {
  it("offsets visible originals by grid steps (cascading)", () => {
    expect(placeCopies([box], viewport, 1)[0]).toMatchObject({ x: 48, y: 64 });
    expect(placeCopies([box], viewport, 2)[0]).toMatchObject({ x: 64, y: 80 });
  });

  it("keeps the group's layout and moves line ends together", () => {
    const [a, b] = placeCopies([box, line], viewport, 1);
    expect(a).toMatchObject({ x: 48, y: 64 });
    expect(b).toMatchObject({ x1: 16, y1: 16, x2: 80, y2: 16 });
  });

  it("centres off-screen originals in the viewport, on the grid", () => {
    const far = { ...box, x: 5000, y: 5000 };
    const [copy] = placeCopies([far], viewport, 1);
    expect(copy).toMatchObject({ x: 352, y: 272 });
  });
});
