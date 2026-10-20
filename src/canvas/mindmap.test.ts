import { describe, expect, it } from "vitest";
import {
  addChild,
  addSibling,
  countNodes,
  findNode,
  layoutMindmap,
  MIND_LAYOUTS,
  type MindNode,
  mindHit,
  mindNeighbour,
  moveNode,
  outdent,
  parseMindmap,
  removeNode,
  reparent,
} from "./mindmap";
import { parseOutline, toOutline } from "./mindmap-text";

const n = (id: string, children: MindNode[] = [], extra: Partial<MindNode> = {}): MindNode => ({
  id,
  text: id,
  children,
  ...extra,
});
const root = n("Платформа", [
  n("Источники", [n("1С"), n("CRM")]),
  n("Загрузка", [n("Airflow", [n("DAG")])]),
  n("Хранилище"),
  n("Отчётность", [n("Superset")]),
]);
const settings = parseMindmap({ root });

describe("parseMindmap", () => {
  it("keeps the tree and its marks, drops duplicates", () => {
    const parsed = parseMindmap({
      root: {
        id: "r",
        text: "R",
        children: [{ id: "a", text: "A", priority: 2, done: true }, { id: "a" }],
      },
    });
    expect(parsed.root.children).toEqual([
      { id: "a", text: "A", children: [], priority: 2, done: true },
    ]);
    expect(parsed.root.layout).toBe("mindmap");
  });
});

describe("editing", () => {
  it("adds children and siblings, moves and removes", () => {
    let tree = addChild(root, "Хранилище", n("Postgres"));
    tree = addSibling(tree, "Postgres", n("ClickHouse"));
    expect(findNode(tree, "Хранилище")?.node.children.map((c) => c.id)).toEqual([
      "Postgres",
      "ClickHouse",
    ]);
    tree = moveNode(tree, "ClickHouse", -1);
    expect(findNode(tree, "Хранилище")?.node.children[0]?.id).toBe("ClickHouse");
    tree = removeNode(tree, "Хранилище");
    expect(findNode(tree, "Postgres")).toBeNull();
    expect(countNodes(tree)).toBe(countNodes(root) - 1);
  });

  it("outdents and moves branches, never into themselves", () => {
    const out = outdent(root, "DAG");
    expect(findNode(out, "DAG")?.parent?.id).toBe("Загрузка");
    expect(reparent(root, "Загрузка", "DAG")).toBe(root);
    expect(findNode(reparent(root, "CRM", "Хранилище"), "CRM")?.parent?.id).toBe("Хранилище");
  });
});

describe("layoutMindmap", () => {
  it("lays the map out both ways from the centre", () => {
    const layout = layoutMindmap(settings, { x: 0, y: 0 });
    const sides = layout.nodes.filter((node) => node.depth === 1).map((node) => node.side);
    expect(sides).toContain(1);
    expect(sides).toContain(-1);
    const center = layout.nodes.find((node) => node.depth === 0);
    for (const node of layout.nodes.filter((other) => other.depth === 1)) {
      if (node.side > 0) expect(node.box.x).toBeGreaterThan(center?.box.x ?? 0);
      else expect(node.box.x).toBeLessThan(center?.box.x ?? 0);
    }
    // Every branch wears its colour on its descendants.
    const airflow = layout.nodes.find((node) => node.node.id === "DAG");
    const branch = layout.nodes.find((node) => node.node.id === "Загрузка");
    expect(airflow?.color).toBe(branch?.color);
    expect(layout.edges.filter((edge) => edge.kind === "taper")).toHaveLength(countNodes(root));
  });

  it("draws every structure without overlapping nodes", () => {
    for (const layout of MIND_LAYOUTS) {
      const laid = layoutMindmap({ root: { ...root, layout } }, { x: 0, y: 0 });
      // A fishbone draws categories and their causes (deeper ones are counted on the cause).
      expect(laid.nodes).toHaveLength(layout === "ishikawa" ? 1 + 4 + 4 : countNodes(root) + 1);
      for (const a of laid.nodes) {
        for (const b of laid.nodes) {
          if (a === b) continue;
          const overlap =
            a.box.x < b.box.x + b.box.width - 1 &&
            b.box.x < a.box.x + a.box.width - 1 &&
            a.box.y < b.box.y + b.box.height - 1 &&
            b.box.y < a.box.y + a.box.height - 1;
          expect(overlap, `${layout}: ${a.node.id} / ${b.node.id}`).toBe(false);
        }
      }
    }
  });

  it("folds a branch and lets a branch take its own structure", () => {
    const folded = parseMindmap({
      root: { ...root, children: [{ ...root.children[0], collapsed: true }] },
    });
    const layout = layoutMindmap(folded, { x: 0, y: 0 });
    expect(layout.nodes.find((node) => node.node.id === "Источники")?.hidden).toBe(2);
    const mixed = parseMindmap({
      root: { ...root, children: [{ ...root.children[1], layout: "org" }] },
    });
    const laid = layoutMindmap(mixed, { x: 0, y: 0 });
    const airflow = laid.nodes.find((node) => node.node.id === "Airflow");
    const load = laid.nodes.find((node) => node.node.id === "Загрузка");
    expect((airflow?.box.y ?? 0) > (load?.box.y ?? 0)).toBe(true);
    expect(load?.ownLayout).toBe(true);
  });

  it("finds nodes and their neighbours", () => {
    const layout = layoutMindmap(settings, { x: 0, y: 0 });
    const box = layout.nodes.find((node) => node.node.id === "CRM")?.box;
    expect(mindHit(layout, { x: (box?.x ?? 0) + 4, y: (box?.y ?? 0) + 4 })).toBe("CRM");
    expect(mindNeighbour(layout, settings.root, "1С", "ArrowDown")).toBe("CRM");
    const side = layout.nodes.find((node) => node.node.id === "Источники")?.side;
    expect(
      mindNeighbour(layout, settings.root, "1С", side === 1 ? "ArrowLeft" : "ArrowRight"),
    ).toBe("Источники");
  });
});

describe("outline", () => {
  it("writes the map and reads it back with the same ids", () => {
    const { text, lines } = toOutline(settings);
    expect(text.split("\n").slice(0, 3)).toEqual(["# Платформа", "- Источники", "  - 1С"]);
    expect(lines.get("CRM")).toBe(4);
    const back = parseOutline(text, settings);
    expect(back.settings).toEqual(settings);
  });

  it("turns a pasted list into branches", () => {
    const back = parseOutline("План\n• Цели\n    • Рост\n• Риски\n1. Сроки", settings, () => "x");
    expect(back.settings.root.text).toBe("План");
    expect(back.settings.root.children.map((c) => c.text)).toEqual(["Цели", "Риски", "Сроки"]);
    expect(back.settings.root.children[0]?.children[0]?.text).toBe("Рост");
  });
});

describe("global mind map appearance", () => {
  it("validates options and keeps previous documents' colourful rounded defaults", () => {
    expect(parseMindmap({ root, colorByBranch: false, roundedBranches: false })).toMatchObject({
      colorByBranch: false,
      roundedBranches: false,
    });
    expect(parseMindmap({ root, colorByBranch: "false", roundedBranches: 0 })).not.toHaveProperty(
      "colorByBranch",
    );
    const layout = layoutMindmap(parseMindmap({ root }), { x: 0, y: 0 });
    expect(new Set(layout.nodes.map((node) => node.color)).size).toBeGreaterThan(1);
    expect(layout.edges.some((edge) => edge.kind === "taper")).toBe(true);
  });

  it("uses neutral colours across every structure without losing explicit branch colours", () => {
    const coloredRoot = {
      ...root,
      children: root.children.map((node) => ({ ...node, color: "orange" as const })),
    };
    for (const layout of MIND_LAYOUTS) {
      const settings = { root: { ...coloredRoot, layout }, colorByBranch: false };
      const laid = layoutMindmap(settings, { x: 0, y: 0 });
      expect(laid.nodes.every((node) => node.color === "grey")).toBe(true);
      expect(laid.edges.every((edge) => edge.color === "grey")).toBe(true);
      expect(settings.root.children[0]?.color).toBe("orange");
      const enabled = layoutMindmap({ ...settings, colorByBranch: true }, { x: 0, y: 0 });
      expect(enabled.nodes.some((node) => node.color === "orange")).toBe(true);
    }
  });

  it("turns curved branches into sharp right angles without moving nodes", () => {
    const rounded = layoutMindmap({ root }, { x: 0, y: 0 });
    const sharp = layoutMindmap({ root, roundedBranches: false }, { x: 0, y: 0 });
    expect(sharp.nodes).toEqual(rounded.nodes);
    expect(sharp.roundedBranches).toBe(false);
    expect(sharp.edges.some((edge) => edge.kind === "taper")).toBe(false);
    expect(sharp.edges.some((edge) => edge.kind === "line" && edge.points.length === 4)).toBe(true);
  });

  it("preserves both settings when the text outline is edited", () => {
    const previous = { root, colorByBranch: false, roundedBranches: false };
    const parsed = parseOutline(`${toOutline(previous).text}\n- Новая ветка`, previous);
    expect(parsed.settings).toMatchObject({ colorByBranch: false, roundedBranches: false });
    expect(countNodes(parsed.settings.root)).toBe(countNodes(root) + 1);
  });
});
