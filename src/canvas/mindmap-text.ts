// A mind map as an outline (pure): «# Тема», then a bulleted list indented
// two spaces a level («- [x] …» for a done node). The outline beside the map
// writes it and reads it back on every change; nodes whose words stay keep
// their id, colour, structure and marks. A pasted list from a letter or a
// wiki page (•, *, +, 1.) becomes branches the same way.
import { MAX_MIND_NODES, type MindmapSettings, type MindNode, walk } from "./mindmap";

export interface OutlineText {
  text: string;
  // 1-based line of each node.
  lines: Map<string, number>;
}

export function toOutline(settings: MindmapSettings): OutlineText {
  const out: string[] = [];
  const lines = new Map<string, number>();
  walk(settings.root, (node, _parent, depth) => {
    if (depth === 0) out.push(`# ${node.text}`);
    else out.push(`${"  ".repeat(depth - 1)}- ${node.done ? "[x] " : ""}${node.text}`);
    lines.set(node.id, out.length);
  });
  return { text: out.join("\n"), lines };
}

export interface ParsedOutline {
  settings: MindmapSettings;
  // Each line's node.
  ids: Map<number, string>;
}

const BULLET = /^(\s*)(?:[-*+•–]|\d+[.)])\s+(.*)$/;

export function parseOutline(
  source: string,
  previous: MindmapSettings,
  newId: () => string = () => crypto.randomUUID(),
): ParsedOutline {
  // What was there, by its words, in order: reused for the same words.
  const before = new Map<string, MindNode[]>();
  walk(previous.root, (node) => {
    const key = node.text.trim().toLowerCase();
    before.set(key, [...(before.get(key) ?? []), node]);
  });
  const used = new Set<string>();
  const make = (text: string, done: boolean): MindNode => {
    const match = (before.get(text.trim().toLowerCase()) ?? []).find((node) => !used.has(node.id));
    if (match) used.add(match.id);
    const {
      children: _children,
      done: _done,
      ...kept
    } = match ?? { id: newId(), text, children: [] };
    return { ...kept, text, children: [], ...(done && { done: true as const }) };
  };
  const ids = new Map<number, string>();
  let root: MindNode | null = null;
  // The open path: the node at each indentation level.
  const path: { indent: number; node: MindNode }[] = [];
  let count = 0;
  source.split("\n").forEach((full, index) => {
    const line = index + 1;
    if (!full.trim() || count >= MAX_MIND_NODES) return;
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(full);
    if (heading && !root) {
      root = make(heading[1]?.trim() ?? "", false);
      root.layout = previous.root.layout ?? root.layout ?? "mindmap";
      ids.set(line, root.id);
      count++;
      return;
    }
    const bullet = BULLET.exec(full);
    const indent = (bullet ? (bullet[1] ?? "") : (/^\s*/.exec(full)?.[0] ?? "")).replace(
      /\t/g,
      "  ",
    ).length;
    let words = (bullet ? (bullet[2] ?? "") : full).trim();
    const done = /^\[[xX]\]\s*/.test(words);
    words = words.replace(/^\[[ xX]\]\s*/, "");
    if (!root) {
      // A list without a heading: its first line is the centre.
      root = make(words, false);
      root.layout = previous.root.layout ?? "mindmap";
      ids.set(line, root.id);
      count++;
      return;
    }
    const node = make(words, done);
    while (path.length > 0 && (path.at(-1)?.indent ?? 0) >= indent) path.pop();
    const parent = path.at(-1)?.node ?? root;
    parent.children.push(node);
    path.push({ indent, node });
    ids.set(line, node.id);
    count++;
  });
  const center: MindNode = root ?? { ...previous.root, children: [] };
  return { settings: { ...previous, root: center }, ids };
}
