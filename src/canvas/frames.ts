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
import { type Box, nodeBounds, type Point, snap } from "./geometry";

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
    !!id && (byId.get(id)?.type === "frame" || byId.get(id)?.type === "container");
  const parent = new Map<string, string>();
  for (const node of nodes) {
    if (node.type !== "line" && isFrame(node.parent)) {
      const holder = byId.get(node.parent);
      if (
        holder?.type === "container" &&
        (node.type === "frame" ||
          node.type === "sequence" ||
          node.type === "mindmap" ||
          node.type === "datamodel")
      )
        continue;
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
  // Malformed remote nesting never exceeds four visible container levels.
  for (const node of nodes) {
    if (node.type !== "container") continue;
    let depth = 1;
    for (let up = parent.get(node.id); up !== undefined; up = parent.get(up)) {
      if (byId.get(up)?.type === "container") depth++;
    }
    if (depth > 4) parent.delete(node.id);
  }
  const depth = (id: string) => {
    let d = 0;
    for (let up = parent.get(id); up !== undefined; up = parent.get(up)) d++;
    return d;
  };
  // Lines: the deepest frame (topmost among equals) holding both ends.
  const frames = nodes.filter((node) => node.type === "frame" || node.type === "container");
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
  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (let i = order.length - 1; i >= 0; i--) {
    const node = order[i] as StyledNode;
    if (node.type === "frame" && !banned.has(node.id) && contains(nodeBounds(node), p)) {
      if (visibleAt(byId, tree, node.id, p)) return node.id;
    }
  }
  return null;
}

// Whether a node's frames that clip let `p` through (`byId`: the nodes by
// id, built once by the caller — it is asked in loops over the page).
export function visibleAt(
  byId: ReadonlyMap<string, StyledNode>,
  tree: FrameTree,
  id: string,
  p: Point,
): boolean {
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

// A frame's size grown to keep `box` inside it, 32 px clear of its right and
// bottom edges (on the grid; it never shrinks): what a diagram's frame does
// when the diagram grows, and the agent's own frames with what it puts in
// them. Null when the box fits already, or when the frame is a sheet of a
// format (that keeps its size: what is past its edge is cut).
export function grownFrame(
  frame: Box & { format?: string },
  box: Box,
): { width: number; height: number } | null {
  if (frame.format) return null;
  const right = snap(box.x + box.width + 32);
  const bottom = snap(box.y + box.height + 32);
  if (right <= frame.x + frame.width && bottom <= frame.y + frame.height) return null;
  return {
    width: Math.max(frame.width, right - frame.x),
    height: Math.max(frame.height, bottom - frame.y),
  };
}

// The name a new frame gets: «Фрейм 3» when there are two (a frame is a
// sheet of no kind: what is on it makes it a schema or a diagram).
export function newFrameName(frames: number): string {
  return `Фрейм ${frames + 1}`;
}

// --- the sheet: format, orientation, print margins (the design's 5.1–5.3) ---
//
// A frame may follow a paper or screen format (`format`, absent: «Свой
// размер»): its size is the format's at 96 dpi in its `orientation`, set
// exactly (not on the grid). Choosing one resizes the frame from its
// top-left corner; dragging an edge makes it «Свой размер» again (the
// orientation stays). Print margins (`printMargins`, mm) are an inner band
// the stamp and the legend keep inside, tinted on the canvas while
// «Показывать границы листа» (`sheetBounds`) is on — an editing aid, never
// printed.

export const SHEET_FORMATS = [
  "a5",
  "a4",
  "a3",
  "a2",
  "a1",
  "letter",
  "slide169",
  "slide43",
] as const;
export type PaperFormat = (typeof SHEET_FORMATS)[number];
export type SheetFormat = PaperFormat | "custom";
export type Orientation = "landscape" | "portrait";

export interface FormatInfo {
  name: string;
  group: "paper" | "screen";
  // Width × height in px at 96 dpi, in its natural orientation.
  size: readonly [number, number];
  natural: Orientation;
  // Paper: width × height in mm, portrait.
  mm?: readonly [number, number];
}

export const FORMAT_INFO: Record<PaperFormat, FormatInfo> = {
  a5: { name: "A5", group: "paper", size: [559, 794], natural: "portrait", mm: [148, 210] },
  a4: { name: "A4", group: "paper", size: [794, 1123], natural: "portrait", mm: [210, 297] },
  a3: { name: "A3", group: "paper", size: [1123, 1587], natural: "portrait", mm: [297, 420] },
  a2: { name: "A2", group: "paper", size: [1587, 2245], natural: "portrait", mm: [420, 594] },
  a1: { name: "A1", group: "paper", size: [2245, 3179], natural: "portrait", mm: [594, 841] },
  letter: {
    name: "Letter",
    group: "paper",
    size: [816, 1056],
    natural: "portrait",
    mm: [216, 279],
  },
  slide169: { name: "Слайд 16:9", group: "screen", size: [1920, 1080], natural: "landscape" },
  slide43: { name: "Слайд 4:3", group: "screen", size: [1024, 768], natural: "landscape" },
};

export const ORIENTATION_NAMES: Record<Orientation, string> = {
  landscape: "альбом",
  portrait: "книжный",
};

export const parseSheetFormat = (value: unknown): SheetFormat =>
  (SHEET_FORMATS as readonly unknown[]).includes(value) ? (value as PaperFormat) : "custom";

export const parseOrientation = (value: unknown): Orientation | null =>
  value === "landscape" || value === "portrait" ? value : null;

// A format's size in an orientation (px); null for «Свой размер».
export function sheetSize(
  format: SheetFormat,
  orientation: Orientation,
): { width: number; height: number } | null {
  if (format === "custom") return null;
  const { size, natural } = FORMAT_INFO[format];
  const [a, b] = orientation === natural ? size : [size[1], size[0]];
  return { width: a, height: b };
}

interface SheetLike {
  width: number;
  height: number;
  format?: SheetFormat;
  orientation?: Orientation;
}

// How a frame stands: a format's as chosen (its natural one when none was
// kept); «Свой размер» by its sides.
export function frameOrientation(frame: SheetLike): Orientation {
  const format = frame.format ?? "custom";
  if (format !== "custom") return frame.orientation ?? FORMAT_INFO[format].natural;
  return frame.width >= frame.height ? "landscape" : "portrait";
}

// What choosing a format writes: the format, its orientation (the frame's
// own) and its size — from the top-left corner, which stays. «Свой размер»
// keeps the size.
export function formatPatch(
  frame: SheetLike,
  format: SheetFormat,
): { format: SheetFormat; orientation: Orientation; width?: number; height?: number } {
  const orientation = frameOrientation(frame);
  return { format, orientation, ...sheetSize(format, orientation) };
}

// What turning the sheet writes: a format's size the other way round, or
// «Свой размер»'s sides swapped (nothing when it already stands so).
export function orientationPatch(
  frame: SheetLike,
  orientation: Orientation,
): { orientation: Orientation; width?: number; height?: number } {
  const format = frame.format ?? "custom";
  const size = sheetSize(format, orientation);
  if (size) return { orientation, ...size };
  if (frameOrientation(frame) === orientation) return { orientation };
  return { orientation, width: frame.height, height: frame.width };
}

// A frame's edge or corner dragged: it no longer follows its format (the
// orientation stays as it was).
export const resizedFormat = (frame: { format?: SheetFormat }): { format?: "custom" } =>
  frame.format && frame.format !== "custom" ? { format: "custom" } : {};

// «A3 · альбом», «Свой размер».
export function formatLabel(format: SheetFormat, orientation: Orientation): string {
  return format === "custom"
    ? "Свой размер"
    : `${FORMAT_INFO[format].name} · ${ORIENTATION_NAMES[orientation]}`;
}

// The page panel's short form: «A3», «Свой».
export const formatShort = (format: SheetFormat): string =>
  format === "custom" ? "Свой" : FORMAT_INFO[format].name;

// The panel's format field: «A3 · 420 × 297» (mm as the sheet stands),
// «Слайд 16:9 · 1920 × 1080» (px), «Свой размер».
export function formatFieldLabel(format: SheetFormat, orientation: Orientation): string {
  if (format === "custom") return "Свой размер";
  const info = FORMAT_INFO[format];
  const [w, h] = info.mm ?? info.size;
  const [a, b] = orientation === (info.mm ? "portrait" : info.natural) ? [w, h] : [h, w];
  return `${info.name} · ${a} × ${b}`;
}

// The list's size beside each format: paper in mm, portrait; screens in px.
export function formatListSize(format: PaperFormat): string {
  const info = FORMAT_INFO[format];
  const [w, h] = info.mm ?? info.size;
  return `${w} × ${h}`;
}

export const PRINT_MARGINS = { default: 10, min: 5, max: 25, step: 5 } as const;

// Print margins (mm) from untrusted data: null when off.
export function parsePrintMargins(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(PRINT_MARGINS.max, Math.max(PRINT_MARGINS.min, Math.round(value)));
}

// Millimetres on the sheet in px (96 dpi).
export const mmToPx = (mm: number): number => (mm * 96) / 25.4;

// «A3 · альбом · поля 10 мм», above a sheet whose bounds are shown.
export function sheetCaption(
  format: SheetFormat,
  orientation: Orientation,
  margins: number | null,
): string {
  const label = formatLabel(format, orientation);
  return margins ? `${label} · поля ${margins} мм` : label;
}

// --- the stamp and the legend on the sheet ---

export type SheetCorner = "left" | "right";

// The two parts of a sheet's decoration: picked on the canvas on their own
// (each with its panel), though both are fields of the frame.
export type SheetPart = "stamp" | "legend";

// Without print margins the stamp and the legend stand this far in from the
// sheet's sides and bottom (the design's 5.1: both feet on one line); with
// margins they stand on the margins' line. A legend in the stamp's way
// stands `DECOR_GAP` above it.
export const DECOR_INSET = { x: 48, y: 40 } as const;
export const DECOR_GAP = 16;

// How far in the decoration stands: the print margins (px), else
// `DECOR_INSET`.
export function decorInset(margins: number): { x: number; y: number } {
  return margins > 0 ? { x: margins, y: margins } : DECOR_INSET;
}

// A one-line stamp's width: across the sheet, between the decoration's insets.
export const lineStampWidth = (sheetWidth: number, margins: number): number =>
  Math.max(0, sheetWidth - 2 * decorInset(margins).x);

interface DecorSize {
  corner: SheetCorner;
  width: number;
  height: number;
}

// Where the stamp and the legend go on a sheet: in their bottom corner,
// `decorInset(inset)` in (`inset`: the print margins, px) — a stamp drawn
// as one line across the bottom —, a legend in the stamp's way above it.
export function sheetDecorBoxes(
  sheet: Box,
  inset: number,
  stamp: (DecorSize & { line: boolean }) | null,
  legend: DecorSize | null,
): { stamp: Box | null; legend: Box | null } {
  const off = decorInset(inset);
  const left = sheet.x + off.x;
  const right = sheet.x + sheet.width - off.x;
  const bottom = sheet.y + sheet.height - off.y;
  const stampBox = stamp
    ? stamp.line
      ? {
          x: left,
          y: bottom - stamp.height,
          width: Math.max(0, right - left),
          height: stamp.height,
        }
      : {
          x: stamp.corner === "right" ? right - stamp.width : left,
          y: bottom - stamp.height,
          width: stamp.width,
          height: stamp.height,
        }
    : null;
  if (!legend) return { stamp: stampBox, legend: null };
  const x = legend.corner === "right" ? right - legend.width : left;
  let foot = bottom;
  if (stampBox && x < stampBox.x + stampBox.width && x + legend.width > stampBox.x) {
    foot = Math.min(foot, stampBox.y - DECOR_GAP);
  }
  return {
    stamp: stampBox,
    legend: { x, y: foot - legend.height, width: legend.width, height: legend.height },
  };
}

// The chip under a selected part (the design's 5.4: «легенда · авто»): a
// stamp's view, a legend's gathering (frozen rows: «вручную»).
export function sheetPartChip(
  part: SheetPart,
  state: { line?: boolean; frozen?: boolean },
): string {
  if (part === "stamp") return `штамп · ${state.line ? "строка" : "полный"}`;
  return `легенда · ${state.frozen ? "вручную" : "авто"}`;
}

// The print margins' hint in the frame panel: «A3 · 10 мм» (the margins it
// has, or would get).
export function marginsHint(format: SheetFormat, margins: number | null): string {
  const name = format === "custom" ? "Свой размер" : FORMAT_INFO[format].name;
  return `${name} · ${margins ?? PRINT_MARGINS.default} мм`;
}
