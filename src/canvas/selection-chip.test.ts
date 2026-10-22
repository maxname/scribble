import { describe, expect, it } from "vitest";
import { parseContainer } from "./container";
import type { StyledNode } from "./doc";
import { frameTree } from "./frames";
import { chipTitle, layoutChipLabel, nodeTypeName, sizeChipLabel } from "./selection-chip";
import { DEFAULT_STYLE } from "./style";

const node = (patch: Partial<StyledNode>): StyledNode =>
  ({
    id: "n",
    type: "rect",
    x: 0,
    y: 0,
    width: 315,
    height: 69,
    style: DEFAULT_STYLE,
    text: "",
    ...patch,
  }) as StyledNode;

describe("selection chip", () => {
  it("names a node by its type, a library block by its form", () => {
    expect(nodeTypeName(node({}))).toBe("Прямоугольник");
    expect(nodeTypeName(node({ type: "ellipse" }))).toBe("Эллипс");
    expect(nodeTypeName(node({ type: "shape", kind: "database" }))).toBe("База данных");
    expect(nodeTypeName(node({ type: "shape", kind: "process" }))).toBe("Процесс");
    expect(nodeTypeName(node({ type: "frame" }))).toBe("Фрейм");
    expect(nodeTypeName(node({ type: "sticker" }))).toBe("Стикер");
    expect(nodeTypeName(node({ type: "container" }))).toBe("Контейнер");
    expect(nodeTypeName(node({ type: "sequence" }))).toBe("Последовательность");
    expect(nodeTypeName(node({ type: "mindmap" }))).toBe("Карта мыслей");
  });

  it("gives a line no chip", () => {
    const line = { id: "l", type: "line", x1: 0, y1: 0, x2: 10, y2: 0 } as const;
    expect(nodeTypeName({ ...line, style: DEFAULT_STYLE, text: "" })).toBeNull();
  });

  it("says what is selected before the size", () => {
    const box = { x: 0, y: 0, width: 315.4, height: 68.6 };
    expect(sizeChipLabel(chipTitle({ nodes: [node({})], group: null, units: 1 }), box)).toBe(
      "Прямоугольник · 315 × 69",
    );
    expect(
      sizeChipLabel(
        chipTitle({ nodes: [node({}), node({ id: "b" })], group: null, units: 3 }),
        box,
      ),
    ).toBe("3 элемента · 315 × 69");
    expect(
      sizeChipLabel(
        chipTitle({ nodes: [node({}), node({ id: "b" })], group: "Шлюз", units: 1 }),
        box,
      ),
    ).toBe("Группа «Шлюз» · 315 × 69");
    expect(sizeChipLabel(null, box)).toBe("315 × 69");
  });
});

describe("treemap chip", () => {
  const container = (id: string, layout: string, parent?: string): StyledNode =>
    node({ id, type: "container", parent, container: parseContainer({ layout }) });
  const block = (id: string, parent: string): StyledNode => node({ id, parent });

  it("counts the tiles and the blocks inside", () => {
    const nodes = [
      container("map", "treemap"),
      container("a", "free", "map"),
      container("b", "free", "map"),
      block("a1", "a"),
      block("a2", "a"),
      block("b1", "b"),
      node({ id: "s", type: "sticker", parent: "b" }),
    ];
    const tree = frameTree(nodes);
    expect(layoutChipLabel(nodes, tree, nodes[0] as StyledNode)).toBe("Контейнер · тримап · 2 × 3");
  });

  it("leaves other nodes to their size", () => {
    const nodes = [container("rows", "rows"), node({ id: "r" })];
    const tree = frameTree(nodes);
    expect(layoutChipLabel(nodes, tree, nodes[0] as StyledNode)).toBeNull();
    expect(layoutChipLabel(nodes, tree, nodes[1] as StyledNode)).toBeNull();
  });
});
