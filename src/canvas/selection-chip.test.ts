import { describe, expect, it } from "vitest";
import type { StyledNode } from "./doc";
import { chipTitle, nodeTypeName, sizeChipLabel } from "./selection-chip";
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
    expect(nodeTypeName(node({ type: "table" }))).toBe("Таблица");
    expect(nodeTypeName(node({ type: "sticker" }))).toBe("Стикер");
    expect(nodeTypeName(node({ type: "legend" }))).toBe("Легенда");
    expect(nodeTypeName(node({ type: "stamp" }))).toBe("Штамп");
    expect(nodeTypeName(node({ type: "zone" }))).toBe("Зона");
    expect(nodeTypeName(node({ type: "lanes" }))).toBe("Дорожки");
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
