import { describe, expect, it } from "vitest";
import type { StyledNode } from "./doc";
import { layerName, layerRows, pageTree } from "./layers";
import { DEFAULT_STYLE } from "./style";

const shape = (
  id: string,
  type: "rect" | "frame",
  x: number,
  y: number,
  size: number,
  extra: Partial<StyledNode> = {},
): StyledNode =>
  ({
    id,
    type,
    x,
    y,
    width: size,
    height: size,
    style: DEFAULT_STYLE,
    text: "",
    ...extra,
  }) as StyledNode;

const line = (id: string, from: string, to: string): StyledNode =>
  ({
    id,
    type: "line",
    x1: 9999,
    y1: 9999,
    x2: 9999,
    y2: 9999,
    startBinding: { nodeId: from, side: null },
    endBinding: { nodeId: to, side: null },
    style: DEFAULT_STYLE,
    text: "",
  }) as StyledNode;

describe("layerRows", () => {
  const nodes = [
    shape("f", "frame", 0, 0, 400, { text: "Контур PROD\nвторая строка" }),
    shape("a", "rect", 16, 16, 64, { parent: "f", text: "API" }),
    shape("b", "rect", 200, 16, 64, { parent: "f" }),
    line("l", "a", "b"),
    shape("c", "rect", 600, 0, 64),
  ];

  it("lists topmost first, frame content indented under the frame", () => {
    const rows = layerRows(nodes, pageTree(nodes));
    expect(rows.map((row) => [row.id, row.depth])).toEqual([
      ["c", 0],
      ["f", 0],
      ["l", 1],
      ["b", 1],
      ["a", 1],
    ]);
    expect(rows.find((row) => row.id === "f")).toMatchObject({ name: "Контур PROD", count: 3 });
  });

  it("hides the content of collapsed frames", () => {
    const rows = layerRows(nodes, pageTree(nodes), new Set(["f"]));
    expect(rows.map((row) => row.id)).toEqual(["c", "f"]);
  });

  it("names unlabelled nodes by type", () => {
    expect(layerName(nodes[2] as StyledNode)).toBe("Прямоугольник");
    expect(layerName(nodes[3] as StyledNode)).toBe("Линия");
    expect(layerName(nodes[1] as StyledNode)).toBe("API");
  });
});
