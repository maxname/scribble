import { describe, expect, it } from "vitest";
import type { LineNode, ShapeNode } from "./geometry";
import {
  BRANCH_COLUMN_GAP,
  branchBlockSize,
  branchBlockStyle,
  branchBlocksBlocked,
  branchToBlocks,
} from "./mind-blocks";
import { type MindmapSettings, type MindNode, mindColors, parseMindmap } from "./mindmap";
import { BUILT_IN_PRESETS } from "./style";

const leaf = (id: string, text = id): MindNode => ({ id, text, children: [] });

const settings: MindmapSettings = parseMindmap({
  root: {
    id: "root",
    text: "Платформа",
    children: [
      {
        id: "load",
        text: "Загрузка",
        children: [
          leaf("airflow", "Airflow"),
          leaf("kafka", "Kafka CDC"),
          leaf("checks", "Проверки"),
        ],
      },
      { id: "store", text: "Хранилище", color: "violet", children: [leaf("gp", "Greenplum")] },
      {
        id: "folded",
        text: "Сроки",
        collapsed: true,
        children: [leaf("q1", "Q1"), leaf("q2", "Q2")],
      },
    ],
  },
});

let counter = 0;
const newId = () => `id-${++counter}`;

const blocksOf = (made: NonNullable<ReturnType<typeof branchToBlocks>>) =>
  made.items.map((item) => item.node).filter((node) => node.type === "rect") as (ShapeNode & {
    text: string;
    style: Record<string, unknown>;
  })[];
const linesOf = (made: NonNullable<ReturnType<typeof branchToBlocks>>) =>
  made.items.map((item) => item.node).filter((node) => node.type === "line") as (LineNode & {
    style: Record<string, unknown>;
  })[];

describe("mindColors", () => {
  it("gives the centre's children colours round the circle and their descendants theirs", () => {
    const colors = mindColors(settings);
    expect(colors.get("root")).toBe("grey");
    expect(colors.get("load")).toBe("blue");
    expect(colors.get("kafka")).toBe("blue");
    expect(colors.get("store")).toBe("violet");
    expect(colors.get("gp")).toBe("violet");
    // Folded parts too.
    expect(colors.get("q1")).toBe("violet");
  });

  it("is grey everywhere with «Цвет по веткам» off", () => {
    const colors = mindColors({ ...settings, colorByBranch: false });
    expect(new Set(colors.values())).toEqual(new Set(["grey"]));
  });
});

describe("branchToBlocks", () => {
  it("makes a block per node and a line per branch, names from the words", () => {
    const made = branchToBlocks(settings, "load", { newId });
    expect(made).not.toBeNull();
    if (!made) return;
    expect(blocksOf(made).map((block) => block.text)).toEqual([
      "Загрузка",
      "Airflow",
      "Kafka CDC",
      "Проверки",
    ]);
    const lines = linesOf(made);
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(line.startBinding).toEqual({ nodeId: made.blocks.get("load"), side: "right" });
      expect(line.endBinding?.side).toBe("left");
      expect(line.style.routing).toBe("orthogonal");
    }
    expect(lines.map((line) => line.endBinding?.nodeId)).toEqual(
      ["airflow", "kafka", "checks"].map((id) => made.blocks.get(id)),
    );
    // Blocks before lines (lines on top), ids unique.
    expect(made.items.findIndex((item) => item.node.type === "line")).toBe(4);
    expect(new Set(made.items.map((item) => item.id)).size).toBe(made.items.length);
  });

  it("lays the tree out from left to right on the grid, a parent centred on its children", () => {
    const made = branchToBlocks(settings, "load", { newId });
    if (!made) throw new Error("no blocks");
    const [parent, ...kids] = blocksOf(made) as ShapeNode[];
    if (!parent) throw new Error("no parent");
    for (const block of blocksOf(made)) {
      for (const value of [block.x, block.y, block.width, block.height]) {
        expect(value % 16).toBe(0);
      }
    }
    expect(parent.x).toBe(0);
    for (const kid of kids) expect(kid.x).toBe(parent.width + BRANCH_COLUMN_GAP);
    // Leaves one under another, without overlapping.
    for (let i = 1; i < kids.length; i++) {
      const above = kids[i - 1] as ShapeNode;
      expect((kids[i] as ShapeNode).y).toBeGreaterThanOrEqual(above.y + above.height);
    }
    const first = kids[0] as ShapeNode;
    const last = kids.at(-1) as ShapeNode;
    const middle = (first.y + last.y + last.height) / 2;
    expect(Math.abs(parent.y + parent.height / 2 - middle)).toBeLessThanOrEqual(8);
    expect(made.width).toBe(Math.max(...blocksOf(made).map((block) => block.x + block.width)));
    expect(made.height).toBe(Math.max(...blocksOf(made).map((block) => block.y + block.height)));
  });

  it("takes folded parts along and keeps blocks of different levels apart", () => {
    const made = branchToBlocks(settings, "root", { newId });
    if (!made) throw new Error("no blocks");
    expect(blocksOf(made)).toHaveLength(10);
    expect(linesOf(made)).toHaveLength(9);
    const blocks = blocksOf(made) as ShapeNode[];
    for (const a of blocks) {
      for (const b of blocks) {
        if (a === b) continue;
        const apart =
          a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y;
        expect(apart).toBe(true);
      }
    }
  });

  it("colours blocks by their branch through the nearest preset, the branch's node bold", () => {
    const made = branchToBlocks(settings, "store", { newId, line: { strokeColor: "#57504b" } });
    if (!made) throw new Error("no blocks");
    const [own, child] = blocksOf(made);
    const purple = BUILT_IN_PRESETS.find((preset) => preset.id === "solid-purple")?.style;
    expect(own?.style).toMatchObject({ ...purple, bold: true });
    expect(child?.style).toMatchObject(purple ?? {});
    expect(child?.style.bold).toBeUndefined();
    expect(linesOf(made)[0]?.style).toMatchObject({ strokeColor: "#57504b" });
    const grey = branchToBlocks({ ...settings, colorByBranch: false }, "store", { newId });
    const gray = BUILT_IN_PRESETS.find((preset) => preset.id === "solid-gray")?.style;
    expect(grey && blocksOf(grey)[0]?.style).toMatchObject(gray ?? {});
  });

  it("is null for a node the map doesn't have, and leaves the map as it was", () => {
    const before = structuredClone(settings);
    expect(branchToBlocks(settings, "missing")).toBeNull();
    branchToBlocks(settings, "root", { newId });
    expect(settings).toEqual(before);
  });

  it("makes a lone node one block", () => {
    const made = branchToBlocks(settings, "gp", { newId });
    expect(made?.items).toHaveLength(1);
    expect(made && { width: made.width, height: made.height }).toEqual(
      branchBlockSize("Greenplum"),
    );
  });
});

describe("branchBlockSize", () => {
  it("fits short names on a line and wraps long ones within a cap", () => {
    expect(branchBlockSize("БД")).toEqual({ width: 128, height: 48 });
    const long = branchBlockSize("Очень длинное название узла карты мыслей, которое не помещается");
    expect(long.width).toBe(288);
    expect(long.height).toBeGreaterThan(48);
    expect(long.height % 16).toBe(0);
  });
});

describe("branchBlockStyle", () => {
  it("maps each branch colour to its preset", () => {
    expect(branchBlockStyle("green")).toMatchObject({ fillColor: "#e3f2ea" });
    expect(branchBlockStyle("grey")).toMatchObject({ fillColor: "#f2efed" });
  });
});

describe("branchBlocksBlocked", () => {
  it("names why the action is off", () => {
    expect(branchBlocksBlocked(true, true)).toBeNull();
    expect(branchBlocksBlocked(false, true)).toBe("Выберите узел на карте");
    expect(branchBlocksBlocked(true, false)).toBe("Схема сейчас не принимает правки");
  });
});
