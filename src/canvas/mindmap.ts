// Mind maps (pure, the design's sheet 16 and the «Карта мыслей» frame): a
// tree of ideas in one node, laid out by itself in one of seven structures —
// from the centre both ways, a logic chart, braces, an org chart, an
// indented tree, a timeline, an Ishikawa fishbone — and a branch may take its
// own structure for its subtree. Branch colours are given round the circle
// and every descendant wears its branch's colour; levels get lighter: a dark
// capsule in the centre, pills for branches, words on a line below them.
import type { Box, Point } from "./geometry";

export const MIND_LAYOUTS = [
  "mindmap",
  "logic",
  "braces",
  "org",
  "tree",
  "timeline",
  "ishikawa",
] as const;
export type MindLayout = (typeof MIND_LAYOUTS)[number];

export const MIND_LAYOUT_INFO: Record<MindLayout, { name: string; hint: string }> = {
  mindmap: { name: "Интеллект-карта", hint: "от центра во все стороны" },
  logic: { name: "Логическая схема", hint: "слева направо, прямые углы" },
  braces: { name: "Фигурные скобки", hint: "состав и разбиение" },
  org: { name: "Оргструктура", hint: "сверху вниз" },
  tree: { name: "Дерево", hint: "вниз с отступами, как оглавление" },
  timeline: { name: "Хронология", hint: "этапы на оси времени" },
  ishikawa: { name: "Исикава", hint: "причины → следствие" },
};

// The branch colours in the panel's order (the design's 2.7: eight light
// swatches in a row).
export const MIND_COLORS = [
  "white",
  "grey",
  "blue",
  "green",
  "orange",
  "yellow",
  "red",
  "violet",
] as const;
export type MindColor = (typeof MIND_COLORS)[number];

// The colours the centre's children take round the circle when they have
// none of their own (the six there were before white and red came, in their
// order: existing maps keep their colours).
export const MIND_BRANCH_COLORS: readonly MindColor[] = [
  "blue",
  "green",
  "violet",
  "orange",
  "yellow",
  "grey",
];

export const MIND_COLOR_INFO: Record<
  MindColor,
  { name: string; line: string; light: string; fill: string }
> = {
  white: { name: "белый", line: "#57504b", light: "#ffffff", fill: "#ffffff" },
  grey: { name: "серый", line: "#a8a09b", light: "#f9f8f7", fill: "#f2efed" },
  blue: { name: "синий", line: "#7fa0da", light: "#f5f8fd", fill: "#e6eefb" },
  green: { name: "зелёный", line: "#6fb08c", light: "#f4faf7", fill: "#e3f2ea" },
  orange: { name: "оранжевый", line: "#e39a62", light: "#fef7f1", fill: "#fdebdd" },
  yellow: { name: "жёлтый", line: "#d2ae3c", light: "#fefaed", fill: "#fcf3d2" },
  red: { name: "красный", line: "#de8a84", light: "#fdf4f3", fill: "#fbe4e2" },
  violet: { name: "фиолетовый", line: "#a28ae0", light: "#f8f5fd", fill: "#eee7fb" },
};

export interface MindNode {
  id: string;
  text: string;
  children: MindNode[];
  collapsed?: true;
  // The branch's colour (on any node: it and its descendants).
  color?: MindColor;
  // The structure of its subtree (else its parent's).
  layout?: MindLayout;
  // Marks after the words.
  progress?: number;
  priority?: 1 | 2 | 3;
  done?: true;
  note?: string;
  link?: { page: string; frame: string };
}

export interface MindmapSettings {
  root: MindNode;
  // Absent in existing documents: both options are enabled.
  colorByBranch?: boolean;
  roundedBranches?: boolean;
}

export const MAX_MIND_NODES = 600;

const clean = (value: unknown, max: number) =>
  typeof value === "string"
    ? value
        .replace(/\s*\n\s*/g, " ")
        .trim()
        .slice(0, max)
    : "";

export function parseMindmap(value: unknown): MindmapSettings {
  const raw = (typeof value === "object" && value !== null ? value : {}) as {
    root?: unknown;
    colorByBranch?: unknown;
    roundedBranches?: unknown;
  };
  const seen = new Set<string>();
  let count = 0;
  const node = (input: unknown, depth: number): MindNode | null => {
    if (typeof input !== "object" || input === null || count >= MAX_MIND_NODES || depth > 30) {
      return null;
    }
    const n = input as Record<string, unknown>;
    const id = clean(n.id, 100);
    if (!id || seen.has(id)) return null;
    seen.add(id);
    count++;
    const link = n.link as { page?: unknown; frame?: unknown } | undefined;
    const note = typeof n.note === "string" ? n.note.slice(0, 2000) : "";
    return {
      id,
      text: clean(n.text, 200),
      children: (Array.isArray(n.children) ? n.children : [])
        .map((child) => node(child, depth + 1))
        .filter((child): child is MindNode => child !== null),
      ...(n.collapsed === true && { collapsed: true as const }),
      ...((MIND_COLORS as readonly unknown[]).includes(n.color) && { color: n.color as MindColor }),
      ...((MIND_LAYOUTS as readonly unknown[]).includes(n.layout) && {
        layout: n.layout as MindLayout,
      }),
      ...(typeof n.progress === "number" &&
        n.progress >= 0 &&
        n.progress <= 100 && { progress: Math.round(n.progress) }),
      ...((n.priority === 1 || n.priority === 2 || n.priority === 3) && {
        priority: n.priority as 1 | 2 | 3,
      }),
      ...(n.done === true && { done: true as const }),
      ...(note.trim() && { note }),
      ...(link &&
        typeof link.page === "string" &&
        typeof link.frame === "string" && { link: { page: link.page, frame: link.frame } }),
    };
  };
  const root = node(raw.root, 0) ?? { id: "root", text: "Тема", children: [] };
  return {
    root: { ...root, layout: root.layout ?? "mindmap" },
    ...(typeof raw.colorByBranch === "boolean" && { colorByBranch: raw.colorByBranch }),
    ...(typeof raw.roundedBranches === "boolean" && { roundedBranches: raw.roundedBranches }),
  };
}

// --- the tree ---

export function walk(
  root: MindNode,
  visit: (node: MindNode, parent: MindNode | null, depth: number) => void,
): void {
  const go = (node: MindNode, parent: MindNode | null, depth: number) => {
    visit(node, parent, depth);
    for (const child of node.children) go(child, node, depth + 1);
  };
  go(root, null, 0);
}

export function findNode(
  root: MindNode,
  id: string,
): { node: MindNode; parent: MindNode | null; depth: number } | null {
  let found: { node: MindNode; parent: MindNode | null; depth: number } | null = null;
  walk(root, (node, parent, depth) => {
    if (!found && node.id === id) found = { node, parent, depth };
  });
  return found;
}

export function countNodes(node: MindNode): number {
  return node.children.reduce((sum, child) => sum + 1 + countNodes(child), 0);
}

// A copy of the tree with `id` changed by `change` (null removes it).
export function updateTree(
  root: MindNode,
  id: string,
  change: (node: MindNode) => MindNode | null,
): MindNode {
  const go = (node: MindNode): MindNode | null => {
    if (node.id === id) return change(node);
    return {
      ...node,
      children: node.children.map(go).filter((child): child is MindNode => child !== null),
    };
  };
  return go(root) ?? root;
}

// Adds a child (at the end, or at `index`).
export function addChild(
  root: MindNode,
  parentId: string,
  child: MindNode,
  index?: number,
): MindNode {
  return updateTree(root, parentId, (node) => {
    const children = [...node.children];
    children.splice(index ?? children.length, 0, child);
    const { collapsed: _collapsed, ...open } = node;
    return { ...open, children };
  });
}

// Adds a sibling right after a node (the root has none: a child instead).
export function addSibling(root: MindNode, id: string, sibling: MindNode): MindNode {
  const found = findNode(root, id);
  if (!found?.parent) return addChild(root, root.id, sibling);
  const index = found.parent.children.findIndex((child) => child.id === id);
  return addChild(root, found.parent.id, sibling, index + 1);
}

export function removeNode(root: MindNode, id: string): MindNode {
  return id === root.id ? root : updateTree(root, id, () => null);
}

// A node one place up or down among its siblings.
export function moveNode(root: MindNode, id: string, by: -1 | 1): MindNode {
  const found = findNode(root, id);
  if (!found?.parent) return root;
  const siblings = [...found.parent.children];
  const index = siblings.findIndex((child) => child.id === id);
  const other = index + by;
  if (other < 0 || other >= siblings.length) return root;
  [siblings[index], siblings[other]] = [siblings[other] as MindNode, siblings[index] as MindNode];
  return updateTree(root, found.parent.id, (node) => ({ ...node, children: siblings }));
}

// ⇧Tab: a node goes up a level, right after its parent.
export function outdent(root: MindNode, id: string): MindNode {
  const found = findNode(root, id);
  if (!found?.parent || found.parent.id === root.id) return root;
  const node = found.node;
  return addSibling(removeNode(root, id), found.parent.id, node);
}

// A branch moved under another node (never into itself).
export function reparent(root: MindNode, id: string, target: string): MindNode {
  const found = findNode(root, id);
  if (!found?.parent || id === target || findNode(found.node, target)) return root;
  return addChild(removeNode(root, id), target, found.node);
}

// The colour each node wears, as the map draws it (folded parts too): its
// own, else its branch's — the centre's children get theirs round the
// circle —; the centre grey, and every node grey with «Цвет по веткам» off.
export function mindColors(settings: MindmapSettings): Map<string, MindColor> {
  const colors = new Map<string, MindColor>();
  const neutral = settings.colorByBranch === false;
  const go = (node: MindNode, color: MindColor, depth: number) => {
    colors.set(node.id, neutral ? "grey" : color);
    node.children.forEach((child, i) => {
      const own =
        child.color ??
        (depth === 0 ? (MIND_BRANCH_COLORS[i % MIND_BRANCH_COLORS.length] as MindColor) : color);
      go(child, own, depth + 1);
    });
  };
  go(settings.root, "grey", 0);
  return colors;
}

// --- layout ---

export type MindLevel = "center" | "pill" | "line" | "small";

export interface LaidMindNode {
  node: MindNode;
  depth: number;
  level: MindLevel;
  color: MindColor;
  box: Box;
  // Which way its branch grows (1 right / down, -1 left / up).
  side: 1 | -1;
  // How many are folded inside it.
  hidden: number;
  // Its own structure is set (a small icon on it).
  ownLayout: boolean;
}

export type MindEdge =
  | { kind: "taper"; from: Point; to: Point; widths: [number, number]; color: MindColor }
  | { kind: "line"; points: Point[]; width: number; color: MindColor }
  | { kind: "brace"; x: number; y1: number; y2: number; side: 1 | -1; color: MindColor }
  | { kind: "dot"; at: Point; color: MindColor };

export interface MindmapLayout {
  width: number;
  height: number;
  nodes: LaidMindNode[];
  edges: MindEdge[];
  roundedBranches?: boolean;
}

const LEVEL_FONT: Record<
  MindLevel,
  { size: number; perChar: number; pad: number; height: number }
> = {
  center: { size: 17, perChar: 9.4, pad: 48, height: 60 },
  pill: { size: 13, perChar: 7.3, pad: 26, height: 34 },
  line: { size: 12.5, perChar: 6.8, pad: 10, height: 26 },
  small: { size: 11.5, perChar: 6.2, pad: 10, height: 22 },
};

export function mindLevel(depth: number): MindLevel {
  return depth === 0 ? "center" : depth === 1 ? "pill" : depth === 2 ? "line" : "small";
}

// The centre's second line (the design's «ИС ПАД · 2027» under «Платформа
// данных»): the first line of its note, cut to SUBTITLE_MAX; null for any
// other node or a centre without a note. The centre then draws no note mark.
const SUBTITLE_MAX = 48;
const SUBTITLE_PER_CHAR = 6.2;
export function mindSubtitle(node: MindNode, depth: number): string | null {
  if (depth !== 0 || !node.note) return null;
  const line = node.note
    .split("\n")
    .find((part) => part.trim())
    ?.trim();
  if (!line) return null;
  return line.length > SUBTITLE_MAX ? `${line.slice(0, SUBTITLE_MAX - 1)}…` : line;
}

// The room a node's marks take after its words.
function marksWidth(node: MindNode, hidden: number, subtitle: boolean): number {
  let width = 0;
  if (node.done) width += 20;
  if (node.priority) width += 22;
  if (node.progress !== undefined) width += 20;
  if (node.note && !subtitle) width += 18;
  if (node.link) width += 64;
  if (hidden > 0) width += 30;
  return width;
}

export function nodeSize(node: MindNode, depth: number): { width: number; height: number } {
  const level = mindLevel(depth);
  const font = LEVEL_FONT[level];
  const hidden = node.collapsed ? countNodes(node) : 0;
  const subtitle = mindSubtitle(node, depth);
  const words = Math.max(
    Math.max(level === "center" ? 6 : 2, node.text.length) * font.perChar,
    (subtitle?.length ?? 0) * SUBTITLE_PER_CHAR,
  );
  return {
    width: Math.round(
      Math.max(
        level === "center" ? 140 : 40,
        words + font.pad + marksWidth(node, hidden, subtitle !== null),
      ),
    ),
    height: font.height,
  };
}

const H_GAP = [60, 46, 34, 30];
const V_GAP = [14, 8, 4, 2];
const TAPER: [number, number][] = [
  [10, 3.4],
  [3.4, 2],
  [1.8, 1.3],
];
const STROKE = [2.4, 2, 1.3];

const hGap = (depth: number) => H_GAP[Math.min(depth, H_GAP.length - 1)] as number;
const vGap = (depth: number) => V_GAP[Math.min(depth, V_GAP.length - 1)] as number;
const taper = (depth: number) => TAPER[Math.min(depth - 1, TAPER.length - 1)] as [number, number];
const stroke = (depth: number) => STROKE[Math.min(depth - 1, STROKE.length - 1)] as number;

interface Block {
  width: number;
  height: number;
  // The node's box inside the block.
  node: Box;
  // Draws the block with its top-left corner at (x, y).
  emit(x: number, y: number, out: MindmapLayout): void;
}

type Arrangement = "right" | "left" | "braces-right" | "braces-left" | "org" | "tree" | "timeline";

// Where a branch meets its node: a pill or the centre at its side's middle,
// words on a line at the line's end.
function anchor(box: Box, level: MindLevel, side: 1 | -1, out: boolean): Point {
  const atRight = out ? side > 0 : side < 0;
  const x = atRight ? box.x + box.width : box.x;
  const y = level === "center" || level === "pill" ? box.y + box.height / 2 : box.y + box.height;
  return { x, y };
}

export function layoutMindmap(settings: MindmapSettings, origin: Point): MindmapLayout {
  const root = settings.root;
  const out: MindmapLayout = { width: 0, height: 0, nodes: [], edges: [] };
  const rootLayout = root.layout ?? "mindmap";
  const colorOf = (index: number) =>
    MIND_BRANCH_COLORS[index % MIND_BRANCH_COLORS.length] as MindColor;

  const visible = (node: MindNode) => (node.collapsed ? [] : node.children);

  const arrangementOf = (layout: MindLayout, side: 1 | -1): Arrangement => {
    switch (layout) {
      case "org":
        return "org";
      case "tree":
        return "tree";
      case "timeline":
        return "timeline";
      case "braces":
        return side > 0 ? "braces-right" : "braces-left";
      default:
        return side > 0 ? "right" : "left";
    }
  };

  const laidNode = (
    node: MindNode,
    depth: number,
    color: MindColor,
    side: 1 | -1,
    box: Box,
    inherited: MindLayout,
  ): LaidMindNode => ({
    node,
    depth,
    level: mindLevel(depth),
    color,
    box,
    side,
    hidden: node.collapsed ? countNodes(node) : 0,
    ownLayout: depth > 0 && !!node.layout && node.layout !== inherited,
  });

  // A node with its subtree, its children arranged by its structure.
  const measure = (
    node: MindNode,
    depth: number,
    color: MindColor,
    side: 1 | -1,
    inherited: MindLayout,
  ): Block => {
    const layout = node.layout ?? inherited;
    const size = nodeSize(node, depth);
    const level = mindLevel(depth);
    const kids = visible(node).map((child, i) =>
      measure(child, depth + 1, child.color ?? (depth === 0 ? colorOf(i) : color), side, layout),
    );
    const arrangement = arrangementOf(layout, side);
    const self = (box: Box) => laidNode(node, depth, color, side, box, inherited);
    const kidColor = (i: number) => {
      const child = visible(node)[i] as MindNode;
      return child.color ?? (depth === 0 ? colorOf(i) : color);
    };
    if (kids.length === 0) {
      return {
        width: size.width,
        height: size.height,
        node: { x: 0, y: 0, ...size },
        emit: (x, y, o) => o.nodes.push(self({ x, y, ...size })),
      };
    }
    const gap = vGap(depth);
    const h = hGap(depth);
    if (arrangement === "org") {
      const kidsWidth = kids.reduce((sum, k) => sum + k.width, 0) + 24 * (kids.length - 1);
      const width = Math.max(size.width, kidsWidth);
      const height = size.height + 40 + Math.max(...kids.map((k) => k.height));
      const nodeBox = { x: (width - size.width) / 2, y: 0, ...size };
      return {
        width,
        height,
        node: nodeBox,
        emit: (x, y, o) => {
          const box = { ...nodeBox, x: x + nodeBox.x, y: y + nodeBox.y };
          o.nodes.push(self(box));
          let left = x + (width - kidsWidth) / 2;
          const mid = box.y + box.height + 20;
          kids.forEach((kid, i) => {
            kid.emit(left, y + size.height + 40, o);
            const top = {
              x: left + kid.node.x + kid.node.width / 2,
              y: y + size.height + 40 + kid.node.y,
            };
            o.edges.push({
              kind: "line",
              points: [
                { x: box.x + box.width / 2, y: box.y + box.height },
                { x: box.x + box.width / 2, y: mid },
                { x: top.x, y: mid },
                top,
              ],
              width: stroke(depth + 1),
              color: kidColor(i),
            });
            left += kid.width + 24;
          });
        },
      };
    }
    if (arrangement === "tree") {
      const indent = 28;
      const width = Math.max(size.width, indent + Math.max(...kids.map((k) => k.width)));
      const height = size.height + kids.reduce((sum, k) => sum + k.height + 6, 0) + 2;
      return {
        width,
        height,
        node: { x: 0, y: 0, ...size },
        emit: (x, y, o) => {
          const box = { x, y, ...size };
          o.nodes.push(self(box));
          let top = y + size.height + 8;
          const rail = x + 14;
          let last = top;
          kids.forEach((kid, i) => {
            kid.emit(x + indent, top, o);
            const at = { x: x + indent + kid.node.x, y: top + kid.node.y + kid.node.height / 2 };
            last = at.y;
            o.edges.push({
              kind: "line",
              points: [{ x: rail, y: at.y }, at],
              width: stroke(depth + 1),
              color: kidColor(i),
            });
            top += kid.height + 6;
          });
          o.edges.push({
            kind: "line",
            points: [
              { x: rail, y: box.y + box.height },
              { x: rail, y: last },
            ],
            width: stroke(depth + 1),
            color: depth === 0 ? "grey" : color,
          });
        },
      };
    }
    if (arrangement === "timeline") {
      const axis = size.height / 2;
      const stageGap = 32;
      const stages = visible(node).map((child, i) =>
        measure(child, depth + 1, kidColor(i), 1, "tree"),
      );
      const stagesWidth =
        stages.reduce((sum, k) => sum + k.width, 0) + stageGap * (stages.length - 1);
      const width = size.width + 40 + stagesWidth;
      const height = axis + 18 + Math.max(...stages.map((k) => k.height));
      return {
        width,
        height,
        node: { x: 0, y: 0, ...size },
        emit: (x, y, o) => {
          const box = { x, y, ...size };
          o.nodes.push(self(box));
          let left = x + size.width + 40;
          const axisY = y + axis;
          stages.forEach((stage, i) => {
            stage.emit(left, axisY + 18, o);
            o.edges.push({ kind: "dot", at: { x: left + 10, y: axisY }, color: kidColor(i) });
            o.edges.push({
              kind: "line",
              points: [
                { x: left + 10, y: axisY },
                { x: left + 10, y: axisY + 18 },
              ],
              width: 1.3,
              color: kidColor(i),
            });
            left += stage.width + stageGap;
          });
          o.edges.push({
            kind: "line",
            points: [
              { x: box.x + box.width, y: axisY },
              { x: left - stageGap + 16, y: axisY },
            ],
            width: 2,
            color: "grey",
          });
        },
      };
    }
    // Rows to one side (with a brace, or a branch to each).
    const right = arrangement === "right" || arrangement === "braces-right";
    const braces = arrangement.startsWith("braces");
    const reach = braces ? h + 18 : h;
    const kidsHeight = kids.reduce((sum, k) => sum + k.height, 0) + gap * (kids.length - 1);
    const width = size.width + reach + Math.max(...kids.map((k) => k.width));
    const height = Math.max(size.height, kidsHeight);
    const nodeBox = { x: right ? 0 : width - size.width, y: (height - size.height) / 2, ...size };
    return {
      width,
      height,
      node: nodeBox,
      emit: (x, y, o) => {
        const box = { ...nodeBox, x: x + nodeBox.x, y: y + nodeBox.y };
        o.nodes.push(self(box));
        let top = y + (height - kidsHeight) / 2;
        const from = anchor(box, level, right ? 1 : -1, true);
        const ends: number[] = [];
        kids.forEach((kid, i) => {
          const left = right ? x + size.width + reach : x + width - size.width - reach - kid.width;
          kid.emit(left, top, o);
          const kidBox = { ...kid.node, x: left + kid.node.x, y: top + kid.node.y };
          const to = anchor(kidBox, mindLevel(depth + 1), right ? 1 : -1, false);
          ends.push(to.y);
          if (!braces) {
            if (rootLayout === "logic" || layout === "logic") {
              const mid = (from.x + to.x) / 2;
              o.edges.push({
                kind: "line",
                points: [from, { x: mid, y: from.y }, { x: mid, y: to.y }, to],
                width: stroke(depth + 1),
                color: kidColor(i),
              });
            } else {
              o.edges.push({
                kind: "taper",
                from,
                to,
                widths: taper(depth + 1),
                color: kidColor(i),
              });
            }
          } else {
            o.edges.push({
              kind: "line",
              points: [{ x: right ? to.x - 10 : to.x + 10, y: to.y }, to],
              width: stroke(depth + 1),
              color: kidColor(i),
            });
          }
          top += kid.height + gap;
        });
        if (braces) {
          const braceX = right ? box.x + box.width + h / 2 + 6 : box.x - h / 2 - 6;
          o.edges.push({
            kind: "brace",
            x: braceX,
            y1: Math.min(...ends),
            y2: Math.max(...ends),
            side: right ? 1 : -1,
            color: depth === 0 ? "grey" : color,
          });
          o.edges.push({
            kind: "line",
            points: [from, { x: braceX - (right ? 8 : -8), y: from.y }],
            width: stroke(depth + 1),
            color: depth === 0 ? "grey" : color,
          });
        }
      },
    };
  };

  // The root: split both ways (mind map), a fishbone, or one structure.
  let block: Block;
  const size = nodeSize(root, 0);
  const rootSelf = (box: Box, side: 1 | -1 = 1) => laidNode(root, 0, "grey", side, box, rootLayout);
  if (rootLayout === "mindmap" && visible(root).length > 0) {
    const kids = visible(root).map((child, i) => ({
      index: i,
      color: child.color ?? colorOf(i),
      child,
    }));
    // Each branch goes to the lighter side, in order (the first to the right).
    const sides: { right: typeof kids; left: typeof kids } = { right: [], left: [] };
    let rightHeight = 0;
    let leftHeight = 0;
    const blocks = new Map<string, Block>();
    for (const kid of kids) {
      const toRight = rightHeight <= leftHeight;
      const measured = measure(kid.child, 1, kid.color, toRight ? 1 : -1, "mindmap");
      blocks.set(kid.child.id, measured);
      if (toRight) {
        sides.right.push(kid);
        rightHeight += measured.height + vGap(0);
      } else {
        sides.left.push(kid);
        leftHeight += measured.height + vGap(0);
      }
    }
    const sideSize = (list: typeof kids) => ({
      width: Math.max(0, ...list.map((k) => (blocks.get(k.child.id) as Block).width)),
      height:
        list.reduce((sum, k) => sum + (blocks.get(k.child.id) as Block).height, 0) +
        vGap(0) * Math.max(0, list.length - 1),
    });
    const r = sideSize(sides.right);
    const l = sideSize(sides.left);
    const leftReach = sides.left.length > 0 ? l.width + hGap(0) : 0;
    const width = leftReach + size.width + (sides.right.length > 0 ? hGap(0) + r.width : 0);
    const height = Math.max(size.height, r.height, l.height);
    const nodeBox = { x: leftReach, y: (height - size.height) / 2, ...size };
    block = {
      width,
      height,
      node: nodeBox,
      emit: (x, y, o) => {
        const box = { ...nodeBox, x: x + nodeBox.x, y: y + nodeBox.y };
        o.nodes.push(rootSelf(box));
        for (const [list, side, total] of [
          [sides.right, 1, r.height],
          [sides.left, -1, l.height],
        ] as const) {
          let top = y + (height - total) / 2;
          for (const kid of list) {
            const kidBlock = blocks.get(kid.child.id) as Block;
            const left = side > 0 ? box.x + box.width + hGap(0) : box.x - hGap(0) - kidBlock.width;
            kidBlock.emit(left, top, o);
            const kidBox = {
              ...kidBlock.node,
              x: left + kidBlock.node.x,
              y: top + kidBlock.node.y,
            };
            o.edges.push({
              kind: "taper",
              from: { x: side > 0 ? box.x + box.width - 4 : box.x + 4, y: box.y + box.height / 2 },
              to: anchor(kidBox, "pill", side, false),
              widths: taper(1),
              color: kid.color,
            });
            top += kidBlock.height + vGap(0);
          }
        }
      },
    };
  } else if (rootLayout === "ishikawa" && visible(root).length > 0) {
    block = fishbone(root, size, colorOf, rootSelf);
  } else {
    block = measure(root, 0, "grey", 1, rootLayout === "mindmap" ? "logic" : rootLayout);
  }
  block.emit(origin.x + 16, origin.y + 16, out);
  if (settings.colorByBranch === false) {
    // This is a view option: individual colours stay on the nodes so that
    // re-enabling branch colours restores the author's choices.
    out.nodes = out.nodes.map((node) => ({ ...node, color: "grey" }));
    out.edges = out.edges.map((edge) => ({ ...edge, color: "grey" }));
  }
  if (settings.roundedBranches === false) {
    out.roundedBranches = false;
    out.edges = out.edges.map((edge) => {
      if (edge.kind !== "taper") return edge;
      const mid = (edge.from.x + edge.to.x) / 2;
      return {
        kind: "line",
        points: [edge.from, { x: mid, y: edge.from.y }, { x: mid, y: edge.to.y }, edge.to],
        width: (edge.widths[0] + edge.widths[1]) / 2,
        color: edge.color,
      };
    });
  }
  out.width = Math.ceil(block.width + 32);
  out.height = Math.ceil(block.height + 32);
  return out;
}

// Ishikawa: the effect at the head on the right, the spine to the left, a
// bone per category (alternately above and below), its causes as ribs.
function fishbone(
  root: MindNode,
  size: { width: number; height: number },
  colorOf: (index: number) => MindColor,
  rootSelf: (box: Box, side?: 1 | -1) => LaidMindNode,
): Block {
  const categories = root.collapsed ? [] : root.children;
  const rib = 24;
  const columns = Math.ceil(categories.length / 2);
  const columnWidth = (i: number) => {
    const pair = [categories[2 * i], categories[2 * i + 1]].filter(Boolean) as MindNode[];
    return (
      Math.max(
        ...pair.map((c) =>
          Math.max(
            nodeSize(c, 1).width,
            ...(c.collapsed ? [] : c.children).map((cause) => nodeSize(cause, 2).width + 40),
          ),
        ),
      ) + 48
    );
  };
  const half = (list: MindNode[]) =>
    Math.max(0, ...list.map((c) => 34 + (c.collapsed ? 0 : c.children.length) * rib + 16));
  const tops = categories.filter((_, i) => i % 2 === 0);
  const bottoms = categories.filter((_, i) => i % 2 === 1);
  const topHeight = half(tops);
  const bottomHeight = half(bottoms);
  const widths = Array.from({ length: columns }, (_, i) => columnWidth(i));
  const spineLength = widths.reduce((sum, w) => sum + w, 0) + 24;
  const width = spineLength + size.width;
  const spineY = Math.max(topHeight, size.height / 2) + 8;
  const height = spineY + Math.max(bottomHeight, size.height / 2) + 8;
  return {
    width,
    height,
    node: { x: spineLength, y: spineY - size.height / 2, ...size },
    emit: (x, y, o) => {
      const head = { x: x + spineLength, y: y + spineY - size.height / 2, ...size };
      o.nodes.push(rootSelf(head, -1));
      o.edges.push({
        kind: "line",
        points: [
          { x, y: y + spineY },
          { x: head.x, y: y + spineY },
        ],
        width: 2.4,
        color: "grey",
      });
      let left = x;
      categories.forEach((category, i) => {
        const column = Math.floor(i / 2);
        if (i % 2 === 0 && column > 0) left += widths[column - 1] as number;
        const up = i % 2 === 0;
        const color = category.color ?? colorOf(i);
        const columnWidth = widths[column] as number;
        const label = nodeSize(category, 1);
        const causes = category.collapsed ? [] : category.children;
        const bone = 34 + causes.length * rib;
        const labelY = up ? y + spineY - bone - 34 + 6 : y + spineY + bone - 6;
        const labelBox = { x: left + 8, y: labelY, ...label };
        const end = { x: left + columnWidth - 16, y: y + spineY };
        const start = { x: left + 8 + label.width / 2, y: up ? labelY + 34 : labelY };
        o.nodes.push({
          node: category,
          depth: 1,
          level: "pill",
          color,
          box: labelBox,
          side: up ? -1 : 1,
          hidden: category.collapsed ? countNodes(category) : 0,
          ownLayout: false,
        });
        o.edges.push({ kind: "line", points: [start, end], width: 2, color });
        causes.forEach((cause, k) => {
          const t = (k + 1) / (causes.length + 1);
          const at = { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
          const causeSize = nodeSize(cause, 2);
          // Above the spine the bone leans over the words: they keep clear
          // of it, a rib joins them to it.
          const slope = Math.abs((end.x - start.x) / (end.y - start.y || 1));
          const clear = up ? causeSize.height * slope + 4 : 2;
          const box = {
            x: at.x - causeSize.width - clear,
            y: at.y - causeSize.height,
            ...causeSize,
          };
          if (up) {
            o.edges.push({
              kind: "line",
              points: [{ x: box.x + box.width, y: at.y }, at],
              width: 1.3,
              color,
            });
          }
          o.nodes.push({
            node: cause,
            depth: 2,
            level: "line",
            color,
            box,
            side: -1,
            // Deeper causes are not drawn on a fishbone: counted on the rib.
            hidden: countNodes(cause),
            ownLayout: false,
          });
        });
      });
    },
  };
}

// What is under a point.
export function mindHit(layout: MindmapLayout, p: Point): string | null {
  for (let i = layout.nodes.length - 1; i >= 0; i--) {
    const { box, node } = layout.nodes[i] as LaidMindNode;
    if (
      p.x >= box.x - 2 &&
      p.x <= box.x + box.width + 2 &&
      p.y >= box.y - 2 &&
      p.y <= box.y + box.height + 2
    ) {
      return node.id;
    }
  }
  return null;
}

// The «+» round the picked node (the design's 2.7, in the map's units): a
// filled one past its outer side for a child (Tab), an outlined one under
// its middle for a sibling (Enter; none on the centre, whose Enter adds a
// child too).
export const MIND_PLUS_RADIUS = 11;
const PLUS_OUT = 12 + MIND_PLUS_RADIUS;
const PLUS_BELOW = 20;
export type MindPlus = "child" | "sibling";

export function mindPlusButtons(laid: LaidMindNode): { kind: MindPlus; at: Point }[] {
  const { box, side, depth } = laid;
  const middle = box.y + box.height / 2;
  const outer = side > 0 ? box.x + box.width + PLUS_OUT : box.x - PLUS_OUT;
  const buttons: { kind: MindPlus; at: Point }[] = [{ kind: "child", at: { x: outer, y: middle } }];
  if (depth > 0) {
    buttons.push({
      kind: "sibling",
      at: { x: box.x + box.width / 2, y: box.y + box.height + PLUS_BELOW },
    });
  }
  return buttons;
}

// Which «+» of the picked node `item` a point is on (3 px of slack), if any.
export function mindPlusAt(layout: MindmapLayout, item: string, p: Point): MindPlus | null {
  const laid = layout.nodes.find((n) => n.node.id === item);
  if (!laid) return null;
  const hit = mindPlusButtons(laid).find(
    ({ at }) => Math.hypot(p.x - at.x, p.y - at.y) <= MIND_PLUS_RADIUS + 3,
  );
  return hit?.kind ?? null;
}

// The node next to one in a direction (keyboard navigation): towards the
// parent or the first child along its side, the previous or next sibling.
export function mindNeighbour(
  layout: MindmapLayout,
  root: MindNode,
  id: string,
  key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown",
): string | null {
  const found = findNode(root, id);
  const laid = layout.nodes.find((n) => n.node.id === id);
  if (!found || !laid) return null;
  const horizontal = key === "ArrowLeft" || key === "ArrowRight";
  if (horizontal) {
    const outward = (key === "ArrowRight" ? 1 : -1) === laid.side || found.depth === 0;
    if (outward) {
      const kids = found.node.collapsed ? [] : found.node.children;
      if (found.depth === 0) {
        const side = key === "ArrowRight" ? 1 : -1;
        return layout.nodes.find((n) => n.depth === 1 && n.side === side)?.node.id ?? null;
      }
      return kids[0]?.id ?? null;
    }
    return found.parent?.id ?? null;
  }
  if (!found.parent) return null;
  const siblings = found.parent.children;
  const index = siblings.findIndex((child) => child.id === id);
  return siblings[index + (key === "ArrowDown" ? 1 : -1)]?.id ?? null;
}
