import { describe, expect, it } from "vitest";
import { curveOf, keepCurve } from "./curve";
import {
  contrastRatio,
  DESK_INK,
  DESK_PAPER,
  deskFill,
  deskLayout,
  deskNode,
  deskRich,
  deskSheet,
  deskStyle,
  readableOn,
} from "./desk";
import type { StyledNode } from "./doc";
import { frameTree } from "./frames";
import type { ShapeType } from "./geometry";
import {
  BUILT_IN_PRESETS,
  colorAlpha,
  DEFAULT_STYLE,
  FRAME_STYLE,
  luminance,
  type NodeStyle,
  PALETTE,
  resolveColor,
  resolveTextColor,
} from "./style";
import { DARK_DESK, documentSurface } from "./surface";

function box(
  id: string,
  type: ShapeType,
  parent?: string,
  style: Partial<NodeStyle> = {},
): StyledNode {
  return {
    id,
    type,
    x: 0,
    y: 0,
    width: 100,
    height: 60,
    ...(parent && { parent }),
    style: { ...(type === "frame" ? FRAME_STYLE : DEFAULT_STYLE), ...style },
    text: id,
  } as StyledNode;
}

function line(id: string, style: Partial<NodeStyle> = {}): StyledNode {
  return {
    id,
    type: "line",
    x1: 0,
    y1: 0,
    x2: 100,
    y2: 0,
    style: { ...DEFAULT_STYLE, ...style },
    text: "label",
  } as StyledNode;
}

// What the words of a node drawn on the desk are drawn on, as the renderer
// sees it (`resolveTextColor` with print colours: `dark = false`).
const color = (value: string) => resolveColor(value, false);

describe("what lies on the desk", () => {
  it("is the blocks, containers and lines with no frame among their holders", () => {
    const nodes = [
      box("sheet", "frame"),
      box("inner", "frame", "sheet"),
      box("on-sheet", "rect", "sheet"),
      box("deep", "rect", "inner"),
      box("loose", "rect"),
      box("pic", "shape"),
      box("box", "container"),
      box("in-box", "rect", "box"),
      box("box-on-sheet", "container", "sheet"),
      box("in-box-on-sheet", "rect", "box-on-sheet"),
      box("sticker", "sticker"),
      box("callout", "callout"),
      box("sequence", "sequence"),
      // Far from the sheet: a line belongs to the frame holding both ends.
      { ...line("wire"), y1: 500, y2: 500 } as StyledNode,
    ];
    nodes.push(box("map", "mindmap"), box("map-on-sheet", "mindmap", "sheet"));
    const { desk, sheets, diagrams } = deskLayout(nodes, frameTree(nodes));
    expect([...desk].sort()).toEqual(["box", "in-box", "loose", "pic", "wire"]);
    expect([...sheets]).toEqual(["sheet"]);
    expect([...diagrams].sort()).toEqual(["map", "sequence"]);
  });

  it("takes a text loose on the desk, its ink words made light; one on a sheet keeps print", () => {
    const nodes = [box("sheet", "frame"), box("note", "text"), box("caption", "text", "sheet")];
    const { desk } = deskLayout(nodes, frameTree(nodes));
    expect([...desk]).toEqual(["note"]);
    const note = nodes[1] as StyledNode;
    expect(resolveTextColor(deskNode(note).style, false)).toBe(DESK_INK);
  });

  it("follows the holder, not the geometry: a block over a sheet it is not in stays", () => {
    const sheet = box("sheet", "frame");
    const over = { ...box("over", "rect"), x: 20, y: 20 } as StyledNode;
    const nodes = [sheet, over];
    expect(deskLayout(nodes, frameTree(nodes)).desk.has("over")).toBe(true);
  });

  it("keeps a line inside a sheet off the desk", () => {
    const sheet = { ...box("sheet", "frame"), width: 400, height: 400 } as StyledNode;
    const a = { ...box("a", "rect", "sheet"), x: 20, y: 20 } as StyledNode;
    const b = { ...box("b", "rect", "sheet"), x: 220, y: 20 } as StyledNode;
    const wire = {
      ...line("wire"),
      x1: 120,
      y1: 50,
      x2: 220,
      y2: 50,
      startBinding: { nodeId: "a", side: null },
      endBinding: { nodeId: "b", side: null },
    } as StyledNode;
    const nodes = [sheet, a, b, wire];
    expect(deskLayout(nodes, frameTree(nodes)).desk.size).toBe(0);
  });
});

describe("colours on the dark desk", () => {
  it("swaps ink and paper", () => {
    expect(deskFill("ink")).toBe(DESK_INK);
    expect(deskFill("paper")).toBe(DESK_PAPER);
    const style = deskStyle(
      box("a", "rect", undefined, { fillStyle: "solid", fillColor: "paper" }),
    );
    expect(color(style.strokeColor)).toBe(DESK_INK);
    expect(color(style.fillColor)).toBe(DESK_PAPER);
  });

  it("turns light fills into dark tints of their hue and keeps dark ones", () => {
    for (const { value } of PALETTE) {
      const fill = deskFill(value);
      if (value === "ink") continue;
      expect(luminance(fill)).toBeLessThanOrEqual(0.5);
      // A block still shows on the desk, a little.
      expect(contrastRatio(fill, DARK_DESK)).toBeGreaterThanOrEqual(1.05);
    }
    expect(deskFill("#14532d")).toBe(0x14532d);
    // A blue pastel stays bluish.
    const blue = deskFill("#e6eefb");
    expect(blue & 0xff).toBeGreaterThan((blue >> 16) & 0xff);
  });

  it("makes every built-in preset read: borders 3:1 on the desk, words 4.5:1 on the fill", () => {
    for (const preset of BUILT_IN_PRESETS) {
      const style = deskStyle(box("a", "rect", undefined, preset.style));
      const fill = color(style.fillColor);
      expect(contrastRatio(color(style.strokeColor), DARK_DESK)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(resolveTextColor(style, false), fill)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("makes plain words and every palette colour read on the desk", () => {
    for (const { value } of PALETTE) {
      const style = deskStyle(box("a", "rect", undefined, { fillStyle: "none", textColor: value }));
      expect(contrastRatio(resolveTextColor(style, false), DARK_DESK)).toBeGreaterThanOrEqual(4.5);
      const wire = deskStyle(line("w", { strokeColor: value, textColor: value }));
      expect(contrastRatio(color(wire.strokeColor), DARK_DESK)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(color(wire.textColor), DARK_DESK)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("puts a library picture's label, lying under it, on the desk", () => {
    const pic = {
      ...box("db", "shape", undefined, { fillColor: "#e6eefb", fillStyle: "solid" }),
      kind: "database",
    } as StyledNode;
    const style = deskStyle(pic);
    expect(contrastRatio(resolveTextColor(style, false), DARK_DESK)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps alpha, patterns and the automatic gradient end", () => {
    const style = deskStyle(
      box("a", "rect", undefined, {
        strokeColor: "#57504b80",
        fillStyle: "hatch",
        fillColor: "#e6eefb",
        gradientColor: "auto",
      }),
    );
    expect(colorAlpha(style.strokeColor)).toBeCloseTo(0x80 / 255, 2);
    expect(style.fillStyle).toBe("hatch");
    // Hatching is lines: lifted to read like a border.
    expect(contrastRatio(color(style.fillColor), DARK_DESK)).toBeGreaterThanOrEqual(3);
    expect(style.gradientColor).toBe("auto");
    const none = deskStyle(box("b", "rect", undefined, { fillStyle: "none", fillColor: "paper" }));
    expect(none.fillColor).toBe("paper");
  });

  it("lifts coloured words and darkens highlights in formatted text", () => {
    const [paragraph] = deskRich(
      [{ runs: [{ text: "a", color: "#1e3a6e" }, { text: "b", bg: "#fcf3d2" }, { text: "c" }] }],
      DARK_DESK,
    );
    const [lifted, highlighted, plain] = paragraph?.runs ?? [];
    expect(contrastRatio(color(lifted?.color ?? ""), DARK_DESK)).toBeGreaterThanOrEqual(4.5);
    expect(luminance(color(highlighted?.bg ?? ""))).toBeLessThanOrEqual(0.5);
    expect(plain).toEqual({ text: "c" });
  });

  it("moves a colour's lightness away from what is under it", () => {
    expect(readableOn(0xffffff, DARK_DESK, 4.5)).toBe(0xffffff);
    const lifted = readableOn(0x1e3a6e, DARK_DESK, 4.5);
    expect(contrastRatio(lifted, DARK_DESK)).toBeGreaterThanOrEqual(4.5);
    const darkened = readableOn(0xe6eefb, 0xffffff, 4.5);
    expect(contrastRatio(darkened, 0xffffff)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("the drawn nodes", () => {
  it("are made once per node, keep a curved line's samples and the other fields", () => {
    const wire = line("w", { routing: "curved" });
    const curve = { start: { x: 1, y: 0 }, end: { x: -1, y: 0 }, points: [] };
    keepCurve(wire, curve as never);
    const drawn = deskNode(wire);
    expect(deskNode(wire)).toBe(drawn);
    expect(curveOf(drawn)).toBe(curve);
    expect({ ...drawn, style: wire.style }).toEqual(wire);
    // The stored node is untouched.
    expect(wire.style.strokeColor).toBe("ink");
  });

  it("put an unfilled sheet on the light paper and leave a filled one", () => {
    const paper = documentSurface(true).sheet;
    const sheet = box("s", "frame", undefined, { fillStyle: "none" });
    expect(color(deskSheet(sheet, paper).style.fillColor)).toBe(paper);
    expect(deskSheet(sheet, paper).style.fillStyle).toBe("solid");
    const filled = box("f", "frame");
    expect(deskSheet(filled, paper)).toBe(filled);
  });
});
