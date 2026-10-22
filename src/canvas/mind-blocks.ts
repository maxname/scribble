// «Ветку → блоки на схеме» (pure, the mockup's 2.8 «Действия» for a picked
// node): a mind map's branch — the node with everything under it, folded
// parts too — as ordinary blocks and lines for the sheet beside the map; the
// map itself is not changed. The blocks are laid out as a tree from left to
// right (a column per level, each as wide as its widest block; leaves one
// under another, a parent centred on its children), all on the grid; a line
// joins each parent's right side to its child's left side, routed at right
// angles. Names are the nodes' words; colours are the branches' as the map
// draws them, through the nearest built-in preset; the branch's own node is
// bold.
import type { NewNode } from "./doc";
import { type Box, GRID } from "./geometry";
import {
  findNode,
  MIND_COLOR_INFO,
  type MindColor,
  type MindmapSettings,
  type MindNode,
  mindColors,
} from "./mindmap";
import { type NodeStyle, nearestPreset } from "./style";

// Between the columns of levels, and between rows.
export const BRANCH_COLUMN_GAP = 64;
export const BRANCH_ROW_GAP = 16;
const MIN_WIDTH = 128;
const MAX_WIDTH = 288;
const MIN_HEIGHT = 48;
// Roughly a 14px sans letter, a line of words, a block's padding.
const PER_CHAR = 7.6;
const LINE = 18;
const PAD = 32;

const up = (value: number) => Math.ceil(value / GRID) * GRID;
const onGrid = (value: number) => Math.round(value / GRID) * GRID;

// A block's size for its words: wide enough for a short name on one line,
// long ones wrap in at most `MAX_WIDTH`.
export function branchBlockSize(text: string): { width: number; height: number } {
  const words = Math.max(1, text.length) * PER_CHAR;
  const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, up(words + PAD)));
  const rows = Math.max(1, Math.ceil(words / (width - PAD)));
  return { width, height: Math.max(MIN_HEIGHT, up(rows * LINE + 24)) };
}

// A block's colours: a branch's tone through the nearest built-in preset
// (grey ones — the centre, every node with «Цвет по веткам» off — «Серый»).
export function branchBlockStyle(color: MindColor): Partial<NodeStyle> {
  return nearestPreset(MIND_COLOR_INFO[color].fill);
}

export interface BranchBlocks {
  // Blocks first, then the lines, from (0, 0); ids from `newId`.
  items: { id: string; node: NewNode }[];
  // The blocks' ids by the nodes they stand for.
  blocks: Map<string, string>;
  width: number;
  height: number;
}

// The branch of `item` (the whole map from its centre) as blocks and lines;
// null when the map has no such node. `line`: the style of the lines (the
// user's defaults for new ones), routed at right angles.
export function branchToBlocks(
  settings: MindmapSettings,
  item: string,
  {
    newId = () => crypto.randomUUID(),
    line = {},
  }: { newId?: () => string; line?: Partial<NodeStyle> } = {},
): BranchBlocks | null {
  const found = findNode(settings.root, item);
  if (!found) return null;
  const colors = mindColors(settings);
  // The columns: each level's widest block.
  const sizes = new Map<string, { width: number; height: number }>();
  const columns: number[] = [];
  const measure = (node: MindNode, level: number) => {
    const size = branchBlockSize(node.text);
    sizes.set(node.id, size);
    columns[level] = Math.max(columns[level] ?? 0, size.width);
    for (const child of node.children) measure(child, level + 1);
  };
  measure(found.node, 0);
  const columnX: number[] = [];
  columns.reduce((x, width, level) => {
    columnX[level] = x;
    return x + width + BRANCH_COLUMN_GAP;
  }, 0);

  const blocks = new Map<string, string>();
  const placed: { node: MindNode; level: number; x: number; y: number }[] = [];
  const links: { from: string; to: string }[] = [];
  // Rows from the top: leaves take the next free one; a parent sits centred
  // on its children, never above where its subtree began nor over the
  // previous one.
  let cursor = 0;
  const place = (node: MindNode, level: number): { y: number; height: number } => {
    const size = sizes.get(node.id) as { width: number; height: number };
    const start = cursor;
    blocks.set(node.id, newId());
    const at = { node, level, x: columnX[level] as number, y: start };
    placed.push(at);
    if (node.children.length > 0) {
      const kids = node.children.map((child) => {
        links.push({ from: node.id, to: child.id });
        return place(child, level + 1);
      });
      const first = kids[0] as { y: number; height: number };
      const last = kids.at(-1) as { y: number; height: number };
      const middle = (first.y + first.height / 2 + last.y + last.height / 2) / 2;
      at.y = Math.max(start, onGrid(middle - size.height / 2));
    }
    cursor = Math.max(cursor, at.y + size.height + BRANCH_ROW_GAP);
    return { y: at.y, height: size.height };
  };
  place(found.node, 0);

  const items: BranchBlocks["items"] = placed.map(({ node, level, x, y }) => ({
    id: blocks.get(node.id) as string,
    node: {
      type: "rect",
      x,
      y,
      ...(sizes.get(node.id) as { width: number; height: number }),
      text: node.text,
      style: {
        ...branchBlockStyle(colors.get(node.id) ?? "grey"),
        radius: 8,
        ...(level === 0 && { bold: true }),
      },
    },
  }));
  const boxes = new Map(items.map(({ id, node }) => [id, node as Box]));
  for (const { from, to } of links) {
    const a = boxes.get(blocks.get(from) as string) as Box;
    const b = boxes.get(blocks.get(to) as string) as Box;
    items.push({
      id: newId(),
      node: {
        type: "line",
        x1: a.x + a.width,
        y1: a.y + a.height / 2,
        x2: b.x,
        y2: b.y + b.height / 2,
        startBinding: { nodeId: blocks.get(from) as string, side: "right" },
        endBinding: { nodeId: blocks.get(to) as string, side: "left" },
        text: "",
        style: { ...line, routing: "orthogonal" },
      },
    });
  }
  const width = (columnX.at(-1) ?? 0) + (columns.at(-1) ?? 0);
  return { items, blocks, width, height: Math.max(0, cursor - BRANCH_ROW_GAP) };
}

// Why the picked branch can't be made blocks now (one line under the
// button); null: it can.
export function branchBlocksBlocked(picked: boolean, writable: boolean): string | null {
  if (!writable) return "Схема сейчас не принимает правки";
  if (!picked) return "Выберите узел на карте";
  return null;
}
