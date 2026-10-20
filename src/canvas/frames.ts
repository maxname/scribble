// Frames (pure): nodes that hold other nodes, like Figma frames.
//
// A shape or frame is in a frame when its `parent` names it (set by dropping
// it there); a parent that is gone, is not a frame or would make a cycle is
// ignored, so remote edits can never break the tree. Lines store no parent:
// a line belongs to the deepest frame holding both its ends, so connectors
// between frames stay on the page (not cut off by either frame).
//
// Siblings keep the page's z-order; a frame's content is drawn right after
// the frame (on top of it, under the frame's later siblings).
import type { StyledNode } from "./doc";
import { type Box, nodeBounds, type Point } from "./geometry";

export interface FrameTree {
  // Effective parent (a frame id) per node in a frame.
  parent: Map<string, string>;
  // Children per frame, in z-order.
  children: Map<string, string[]>;
}

const contains = (box: Box, p: Point) =>
  p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height;

// `nodes` in z-order; lines with their ends resolved.
export function frameTree(nodes: readonly StyledNode[]): FrameTree {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const isFrame = (id: string | null | undefined): id is string =>
    !!id && byId.get(id)?.type === "frame";
  const parent = new Map<string, string>();
  for (const node of nodes) {
    if (node.type !== "line" && isFrame(node.parent)) {
      parent.set(node.id, node.parent);
    }
  }
  // Break cycles: walk up from each node; a node met twice drops its parent.
  for (const node of nodes) {
    const seen = new Set<string>([node.id]);
    let at = node.id;
    for (let up = parent.get(at); up !== undefined; up = parent.get(at)) {
      if (seen.has(up)) {
        parent.delete(at);
        break;
      }
      seen.add(up);
      at = up;
    }
  }
  const depth = (id: string) => {
    let d = 0;
    for (let up = parent.get(id); up !== undefined; up = parent.get(up)) d++;
    return d;
  };
  // Lines: the deepest frame (topmost among equals) holding both ends.
  const frames = nodes.filter((node) => node.type === "frame");
  for (const line of nodes) {
    if (line.type !== "line") continue;
    const a = { x: line.x1, y: line.y1 };
    const b = { x: line.x2, y: line.y2 };
    let best: { id: string; depth: number } | null = null;
    for (const frame of frames) {
      const box = nodeBounds(frame);
      if (contains(box, a) && contains(box, b)) {
        const d = depth(frame.id);
        if (!best || d >= best.depth) best = { id: frame.id, depth: d };
      }
    }
    if (best) parent.set(line.id, best.id);
  }
  const children = new Map<string, string[]>();
  for (const node of nodes) {
    const up = parent.get(node.id);
    if (up !== undefined) {
      const list = children.get(up) ?? [];
      list.push(node.id);
      children.set(up, list);
    }
  }
  return { parent, children };
}

// The nodes in drawing order: top-level nodes in z-order, each frame followed
// by its content (recursively). Hit tests go through it backwards.
export function drawOrder(nodes: readonly StyledNode[], tree: FrameTree): StyledNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const out: StyledNode[] = [];
  const visit = (node: StyledNode) => {
    out.push(node);
    for (const id of tree.children.get(node.id) ?? []) {
      const child = byId.get(id);
      if (child) visit(child);
    }
  };
  for (const node of nodes) {
    if (!tree.parent.has(node.id)) visit(node);
  }
  return out;
}

// Everything inside the given frames, at any depth (not the frames themselves).
export function descendants(tree: FrameTree, ids: Iterable<string>): Set<string> {
  const out = new Set<string>();
  const stack = [...ids];
  while (stack.length > 0) {
    for (const child of tree.children.get(stack.pop() as string) ?? []) {
      if (!out.has(child)) {
        out.add(child);
        stack.push(child);
      }
    }
  }
  return out;
}

// The frames a node is in, innermost first.
export function ancestors(tree: FrameTree, id: string): string[] {
  const out: string[] = [];
  for (let up = tree.parent.get(id); up !== undefined; up = tree.parent.get(up)) {
    out.push(up);
  }
  return out;
}

// The given ids without those inside another of them (moving or deleting a
// frame already takes its content along).
export function outermost(tree: FrameTree, ids: readonly string[]): string[] {
  const set = new Set(ids);
  return ids.filter((id) => !ancestors(tree, id).some((up) => set.has(up)));
}

// The frame a drop at `p` lands in: the innermost (then topmost) frame whose
// box holds the point and that is visible there (inside its clipping
// ancestors), leaving out `exclude` and everything inside it.
export function frameAt(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  p: Point,
  exclude: ReadonlySet<string> = new Set(),
): string | null {
  const banned = new Set([...exclude, ...descendants(tree, exclude)]);
  const order = drawOrder(nodes, tree);
  for (let i = order.length - 1; i >= 0; i--) {
    const node = order[i] as StyledNode;
    if (node.type === "frame" && !banned.has(node.id) && contains(nodeBounds(node), p)) {
      if (visibleAt(nodes, tree, node.id, p)) return node.id;
    }
  }
  return null;
}

// Whether a node's frames that clip let `p` through.
export function visibleAt(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  id: string,
  p: Point,
): boolean {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return ancestors(tree, id).every((up) => {
    const frame = byId.get(up);
    return frame?.type !== "frame" || frame.clip === false || contains(nodeBounds(frame), p);
  });
}

// What comes to the front with nodes dropped into a frame (or onto the page):
// the nodes, everything inside them, the selected lines and the lines
// attached to any of those — so their stacking among themselves stays as it
// was (lines above the shapes they connect).
export function dropGroup(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  moved: readonly string[],
  selected: readonly string[],
): Set<string> {
  const group = new Set([...moved, ...descendants(tree, moved)]);
  const picked = new Set(selected);
  for (const node of nodes) {
    if (
      node.type === "line" &&
      (picked.has(node.id) ||
        group.has(node.startBinding?.nodeId ?? "") ||
        group.has(node.endBinding?.nodeId ?? ""))
    ) {
      group.add(node.id);
    }
  }
  return group;
}

// The z-order with `group` moved to the front, each part keeping its order.
export function toFront(order: readonly string[], group: ReadonlySet<string>): string[] {
  return [...order.filter((id) => !group.has(id)), ...order.filter((id) => group.has(id))];
}

// The name a new frame gets: «Фрейм 3» when there are two (a frame is a
// sheet of no kind: what is on it makes it a schema or a diagram).
export function newFrameName(frames: number): string {
  return `Фрейм ${frames + 1}`;
}
