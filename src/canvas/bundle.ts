// Edge bundles (pure, the design's sheets 6.1–6.5): links that share a block
// laid along one route instead of each its own way. Not a new thing on the
// page: a line joins by naming the block in its own `bundle` field (the
// block may be either of its ends — links in and out, R5), and the block
// keeps only the settings (`bundle` on it: the view, the elbows, the
// grouping, «Собирать автоматически», where the trunk was moved, whether the
// hint was closed), never a list — adding or taking out a link edits that
// line alone, so concurrent edits merge. The links are derived: the lines
// naming a block that is still at one of their ends, the other end on
// another node; fewer than two is no bundle. Stored lines never change: the
// route is derived here, and dropping the field gives each its own back.
// The targets are grouped by the container they lie in (or by direction,
// 60° sectors from the block); each side with links has its own arm: the
// trunk leaves the block, forks once and a branch runs to each group, where
// every link turns off to its own block. A «bus» draws the shared part once,
// in the links' colour and width, with no dots or counts (the links start
// where they leave it); in «metro» every link keeps its own lane, 5px
// apart, in an order where none crosses another.
import { plural } from "@/lib/plural";
import type { StyledNode } from "./doc";
import { ancestors, type FrameTree } from "./frames";
import {
  type Box,
  distanceToSegment,
  GRID,
  type LineNode,
  linePath,
  nodeBounds,
  type Point,
} from "./geometry";
import { layerName } from "./layers";
import { roundedPolyline } from "./outline";
import type { ArrowHead, NodeStyle } from "./style";

export const BUNDLE_MODES = ["bus", "metro"] as const;
export type BundleMode = (typeof BUNDLE_MODES)[number];
export const BUNDLE_GROUPS = ["contour", "direction"] as const;
export type BundleGroupBy = (typeof BUNDLE_GROUPS)[number];
export const BUNDLE_ELBOWS = ["sharp", "rounded"] as const;
export type BundleElbow = (typeof BUNDLE_ELBOWS)[number];
export const BUNDLE_RADIUS = 10;
export const MAX_BUNDLE_RADIUS = 80;

// A bundle's settings, on the block it gathers at.
export interface BundleSettings {
  mode: BundleMode;
  groupBy: BundleGroupBy;
  elbow: BundleElbow;
  radius: number;
  // New lines drawn from or to the block join the bundle.
  autoCollect: boolean;
  // Where the trunk was moved (world px, on the grid); the ends stay.
  offset?: Point;
  // The hint «собрать в пучок?» was closed for this block.
  hintOff?: true;
}

// What a new bundle starts with.
export const NEW_BUNDLE: BundleSettings = {
  mode: "bus",
  groupBy: "contour",
  elbow: "rounded",
  radius: BUNDLE_RADIUS,
  autoCollect: false,
};

const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T): T =>
  (list as readonly unknown[]).includes(value) ? (value as T) : fallback;

// A block's stored settings (untrusted). Older pages' «tree» is the bus;
// what is missing reads as those pages drew it (sharp elbows); membership
// lists of older versions are not read (the conversion moved them onto the
// lines: shared/page-bundles.ts).
export function parseBundle(value: unknown): BundleSettings | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const offset = raw.offset as Partial<Point> | null | undefined;
  const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
  const clamp = (n: number) => Math.max(-100000, Math.min(100000, n));
  return {
    mode: raw.mode === "tree" ? "bus" : oneOf(BUNDLE_MODES, raw.mode, "bus"),
    groupBy: oneOf(BUNDLE_GROUPS, raw.groupBy, "contour"),
    elbow: oneOf(BUNDLE_ELBOWS, raw.elbow, "sharp"),
    radius: finite(raw.radius)
      ? Math.max(0, Math.min(MAX_BUNDLE_RADIUS, raw.radius))
      : BUNDLE_RADIUS,
    autoCollect: raw.autoCollect === true,
    ...(offset &&
      finite(offset.x) &&
      finite(offset.y) && { offset: { x: clamp(offset.x), y: clamp(offset.y) } }),
    ...(raw.hintOff === true && { hintOff: true as const }),
  };
}

// A line's `bundle`: the id of the block it gathers at (untrusted).
export function parseBundleRef(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= 100 ? value : null;
}

// What a bundle can gather at: blocks (not frames, containers, diagrams…).
const BLOCK_TYPES: ReadonlySet<string> = new Set(["rect", "ellipse", "triangle", "shape"]);
export const isBundleBlock = (type: string | undefined): boolean =>
  type !== undefined && BLOCK_TYPES.has(type);

// What a line may lead to from a bundle's block: any node but lines and
// stickers.
const isEnd = (type: string | undefined) =>
  type !== undefined && type !== "line" && type !== "sticker";

// The block a line is a link of a bundle at: the one `bundle` names, when it
// is a block at one of the line's ends (`from`, `to`: the nodes they are
// on) and the other end is on another node (`typeOf`: a node's type, or
// undefined when it is not on the page); else null.
export function memberOf(
  bundle: string | null | undefined,
  from: string | null | undefined,
  to: string | null | undefined,
  typeOf: (id: string) => string | undefined,
): string | null {
  if (!bundle || !isBundleBlock(typeOf(bundle))) return null;
  const other = from === bundle ? to : to === bundle ? from : null;
  return other && other !== bundle && isEnd(typeOf(other)) ? bundle : null;
}

type Line = StyledNode & LineNode;
const typeIn = (byId: ReadonlyMap<string, StyledNode>) => (id: string) => byId.get(id)?.type;
const endsOf = (line: Line) => [line.startBinding?.nodeId, line.endBinding?.nodeId] as const;

// Every bundle's links, by the block they gather at, in z-order (fewer than
// two is no bundle: bundleRoutes leaves those out).
export function bundleMembers(
  nodes: readonly StyledNode[],
  byId: ReadonlyMap<string, StyledNode> = new Map(nodes.map((node) => [node.id, node])),
): Map<string, Line[]> {
  const typeOf = typeIn(byId);
  const members = new Map<string, Line[]>();
  for (const node of nodes) {
    if (node.type !== "line" || !node.bundle) continue;
    const block = memberOf(node.bundle, ...endsOf(node), typeOf);
    if (!block) continue;
    const list = members.get(block);
    if (list) list.push(node);
    else members.set(block, [node]);
  }
  return members;
}

// The bundles as stored, without their routes (what gathering and new
// lines need away from the canvas: the agent's edits, src/agent/edits.ts):
// by block, its links in z-order and its settings — the block's own, else a
// new bundle's, as `bundleRoutes` draws it; fewer than two links is none.
export function storedBundles(
  nodes: readonly StyledNode[],
  byId: ReadonlyMap<string, StyledNode> = new Map(nodes.map((node) => [node.id, node])),
): Map<string, Pick<Bundle, "block" | "settings" | "members">> {
  const bundles = new Map<string, Pick<Bundle, "block" | "settings" | "members">>();
  for (const [block, lines] of bundleMembers(nodes, byId)) {
    const source = byId.get(block);
    if (lines.length < 2 || !source || source.type === "line") continue;
    bundles.set(block, {
      block,
      settings: source.bundle ?? NEW_BUNDLE,
      members: lines.map((line) => line.id),
    });
  }
  return bundles;
}

// The links of a block that are in no bundle drawn (`owners`: the links of
// bundles, bundleRoutes): lines with one end on it and the other on another
// node, by block, for the blocks a bundle can gather at (one pass).
export function looseLinks(
  nodes: readonly StyledNode[],
  byId: ReadonlyMap<string, StyledNode>,
  owners: ReadonlyMap<string, string>,
): Map<string, Line[]> {
  const typeOf = typeIn(byId);
  const links = new Map<string, Line[]>();
  for (const node of nodes) {
    if (node.type !== "line" || owners.has(node.id)) continue;
    const [from, to] = endsOf(node);
    if (!from || !to || from === to) continue;
    for (const [block, other] of [
      [from, to],
      [to, from],
    ] as const) {
      if (!isBundleBlock(typeOf(block)) || !isEnd(typeOf(other))) continue;
      const list = links.get(block);
      if (list) list.push(node);
      else links.set(block, [node]);
    }
  }
  return links;
}

// --- gathering ---

// Where B («Собрать в пучок») gathers selected lines: the block every one
// of them has at an end (a line with a free end does not count). When they
// share both ends, the one with a bundle wins, else the first line's start.
// One line goes only into a bundle there already. Else: why not.
export function gatherTarget(
  selected: readonly StyledNode[],
  bundles: ReadonlyMap<string, Bundle>,
  byId: ReadonlyMap<string, StyledNode>,
): { block: string; lines: string[] } | { reason: string } {
  const typeOf = typeIn(byId);
  const lines = selected.filter((node): node is Line => {
    if (node.type !== "line") return false;
    const [from, to] = endsOf(node);
    return !!from && !!to && from !== to && isEnd(typeOf(from)) && isEnd(typeOf(to));
  });
  if (lines.length === 0) return { reason: "у связей нет общего блока" };
  const [first] = lines as [Line];
  const shared = endsOf(first).filter(
    (id): id is string =>
      !!id && isBundleBlock(typeOf(id)) && lines.every((line) => endsOf(line).includes(id)),
  );
  if (shared.length === 0) return { reason: "у связей нет общего блока" };
  const bundled = (id: string) => bundles.has(id);
  const block = shared.find(bundled) ?? (shared[0] as string);
  if (lines.length < 2 && !bundled(block)) return { reason: "нужны две связи или больше" };
  return { block, lines: lines.map((line) => line.id) };
}

// What a gathering writes on the block: its bundle's settings when it has
// one (the view picked in the mini bar over them), else a new bundle's —
// whether the hint was closed kept.
export function gatherSettings(
  bundle: Pick<Bundle, "settings"> | undefined,
  stored: BundleSettings | undefined,
  patch: Partial<BundleSettings> = {},
): BundleSettings {
  if (bundle) return { ...bundle.settings, ...patch };
  return { ...NEW_BUNDLE, ...patch, ...(stored?.hintOff && { hintOff: true as const }) };
}

// Which way a bundle's links run: all out of its block, all into it, or both.
export function bundleWay(
  bundle: Bundle,
  byId: ReadonlyMap<string, StyledNode>,
): "out" | "in" | "both" {
  const starts = bundle.members.filter((id) => {
    const line = byId.get(id);
    return line?.type === "line" && line.startBinding?.nodeId === bundle.block;
  }).length;
  return starts === bundle.members.length ? "out" : starts === 0 ? "in" : "both";
}

// The block a new line joins at its creation (its bound ends `from`, `to`):
// an end's block whose bundle collects automatically (the start's first).
export function autoBundle(
  from: string | null | undefined,
  to: string | null | undefined,
  bundles: ReadonlyMap<string, Pick<Bundle, "settings">>,
  typeOf: (id: string) => string | undefined,
): string | null {
  for (const block of [from, to]) {
    if (block && bundles.get(block)?.settings.autoCollect && memberOf(block, from, to, typeOf)) {
      return block;
    }
  }
  return null;
}

// --- the selection ---

// The bundle selected whole: the selection is exactly its links (so any
// change of the selection — Esc, ⌘A, the outline — lets go of it).
export function wholeBundle(result: BundleResult, ids: readonly string[]): Bundle | null {
  const block = result.owners.get(ids[0] ?? "");
  const bundle = block ? result.bundles.get(block) : undefined;
  return bundle &&
    ids.length === bundle.members.length &&
    ids.every((id) => result.owners.get(id) === block)
    ? bundle
    : null;
}

// The bundle of the one selected link.
export function linkBundle(result: BundleResult, ids: readonly string[]): Bundle | null {
  const block = ids.length === 1 ? result.owners.get(ids[0] ?? "") : undefined;
  return (block && result.bundles.get(block)) || null;
}

// What the selection is or can make of bundles (the panel, the menu, the
// mini bars): a bundle selected whole (its block's name, settings, links and
// which way they run); one of its links (k of N, «A → B»); lines to gather
// (at the block they share, or why not; the bundle there); a block (its
// links in no bundle — `loose` — and its bundle's size).
export type BundleSelection =
  | {
      kind: "bundle";
      block: string;
      name: string;
      settings: BundleSettings;
      links: number;
      way: "out" | "in" | "both";
    }
  | { kind: "link"; block: string; name: string; index: number; links: number; route: string }
  | {
      kind: "lines";
      lines: number;
      name: string | null;
      reason: string | null;
      mode: BundleMode | null;
      autoCollect: boolean;
    }
  | { kind: "block"; loose: number; links: number };

export function bundleSelection(
  result: BundleResult,
  selected: readonly StyledNode[],
  byId: ReadonlyMap<string, StyledNode>,
  loose: (block: string) => number,
): BundleSelection | null {
  const ids = selected.map((node) => node.id);
  const nameOf = (id: string | null | undefined) => {
    const node = id ? byId.get(id) : undefined;
    return node ? layerName(node) : "";
  };
  const whole = wholeBundle(result, ids);
  if (whole) {
    return {
      kind: "bundle",
      block: whole.block,
      name: nameOf(whole.block),
      settings: whole.settings,
      links: whole.members.length,
      way: bundleWay(whole, byId),
    };
  }
  const link = linkBundle(result, ids);
  const [first] = selected;
  if (link && first?.type === "line") {
    return {
      kind: "link",
      block: link.block,
      name: nameOf(link.block),
      index: link.members.indexOf(first.id) + 1,
      links: link.members.length,
      route: `${nameOf(first.startBinding?.nodeId)} → ${nameOf(first.endBinding?.nodeId)}`,
    };
  }
  if (selected.length === 1 && first && first.type !== "line") {
    const links = result.bundles.get(first.id)?.members.length ?? 0;
    const free = loose(first.id);
    return free >= 2 || links > 0 ? { kind: "block", loose: free, links } : null;
  }
  if (selected.length === 0 || selected.some((node) => node.type !== "line")) return null;
  const target = gatherTarget(selected, result.bundles, byId);
  // One line alone is offered only a bundle at its end.
  if (selected.length === 1 && "reason" in target) return null;
  const bundle = "block" in target ? result.bundles.get(target.block) : undefined;
  return {
    kind: "lines",
    lines: selected.length,
    name: "block" in target ? nameOf(target.block) : null,
    reason: "reason" in target ? target.reason : null,
    mode: bundle?.settings.mode ?? null,
    autoCollect: bundle?.settings.autoCollect ?? false,
  };
}

// The chip on a selected bundle: «Пучок · 10 связей · шина».
export function bundleChip(links: number, mode: BundleMode): string {
  const word = plural(links, ["связь", "связи", "связей"]);
  return `Пучок · ${links} ${word} · ${mode === "bus" ? "шина" : "метро"}`;
}

// --- the hint ---

// A block the hint «N связей из X — собрать в пучок?» is offered for, and
// how many links it has.
export interface BundleHint {
  id: string;
  links: number;
}

const crosses = (a: Point, b: Point, c: Point, d: Point) => {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const vx = d.x - c.x;
  const vy = d.y - c.y;
  const determinant = ux * vy - uy * vx;
  if (Math.abs(determinant) < 1e-8) return false;
  const t = ((c.x - a.x) * vy - (c.y - a.y) * vx) / determinant;
  const u = ((c.x - a.x) * uy - (c.y - a.y) * ux) / determinant;
  return t > 0.001 && t < 0.999 && u > 0.001 && u < 0.999;
};

// Whether two of these paths cross: their interiors, not where links meet at
// their common block (a hand-drawn polyline's segments count too).
export function anyCross(paths: readonly (readonly Point[])[]): boolean {
  for (let i = 0; i < paths.length; i++) {
    const a = paths[i] as readonly Point[];
    for (let j = i + 1; j < paths.length; j++) {
      const b = paths[j] as readonly Point[];
      for (let ai = 1; ai < a.length; ai++) {
        for (let bi = 1; bi < b.length; bi++) {
          if (crosses(a[ai - 1] as Point, a[ai] as Point, b[bi - 1] as Point, b[bi] as Point)) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

// The blocks to offer bundling for: blocks a bundle can gather at, without
// one and with the hint not closed, with three links or more in no bundle,
// two of which cross (`loose`: looseLinks). Kept per block between calls:
// the crossing test runs again only for a block whose links' paths changed
// (the editor asks once per derived scene).
export class BundleHints {
  private readonly known = new Map<string, { key: string; crosses: boolean }>();

  candidates(
    loose: ReadonlyMap<string, readonly Line[]>,
    byId: ReadonlyMap<string, StyledNode>,
    bundles: ReadonlyMap<string, Bundle>,
  ): BundleHint[] {
    const hints: BundleHint[] = [];
    const seen = new Set<string>();
    for (const [id, links] of loose) {
      if (links.length < 3 || bundles.has(id)) continue;
      const block = byId.get(id);
      if (!block || block.type === "line" || block.bundle?.hintOff) continue;
      seen.add(id);
      const paths = links.map((line) => linePath(line));
      const key = paths.map((path) => path.map((p) => `${p.x},${p.y}`).join(" ")).join("|");
      let known = this.known.get(id);
      if (known?.key !== key) {
        known = { key, crosses: anyCross(paths) };
        this.known.set(id, known);
      }
      if (known.crosses) hints.push({ id, links: links.length });
    }
    for (const id of this.known.keys()) if (!seen.has(id)) this.known.delete(id);
    return hints;
  }
}

// --- routes ---

export const LANE = 5;
const STUB = 24;

export interface BundledLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  points: Point[];
}

// A bus's shared part on one side of its block: from the block to the fork,
// or a branch from the fork to a group; `arrow`: the head the links have at
// the block, drawn once where the trunk meets it.
export interface Trunk {
  points: Point[];
  arrow?: ArrowHead;
}

export interface Bundle {
  block: string;
  settings: BundleSettings;
  // Its links, in z-order.
  members: string[];
  // A bus: its shared part, drawn once on the block's view, in the colour
  // and width of its first link.
  bus: { trunks: Trunk[]; color: string; width: number; radius: number } | null;
  // Where the grip that moves the trunk sits (the first arm's fork).
  handle: Point;
  // Everything its routes cover (what decides whether the block's view, which
  // draws a bus's trunk, is on screen).
  extent: Box;
}

export interface BundleResult {
  // By the block each gathers at.
  bundles: Map<string, Bundle>;
  // By link: the block its bundle gathers at.
  owners: Map<string, string>;
  // Links as drawn: a bus's from where they leave the shared part.
  lines: Map<string, BundledLine>;
  // Full routes, a bus's shared part included (selection, hit tests).
  paths: Map<string, Point[]>;
  // Lines drawn with a white casing (metro).
  casing: Set<string>;
}

export const emptyBundles = (): BundleResult => ({
  bundles: new Map(),
  owners: new Map(),
  lines: new Map(),
  paths: new Map(),
  casing: new Set(),
});

type Axis = { toUV(p: Point): Point; fromUV(p: Point): Point };

const AXES: Record<"right" | "left" | "down" | "up", Axis> = {
  right: { toUV: (p) => ({ x: p.x, y: p.y }), fromUV: (p) => ({ x: p.x, y: p.y }) },
  left: { toUV: (p) => ({ x: -p.x, y: p.y }), fromUV: (p) => ({ x: -p.x, y: p.y }) },
  down: { toUV: (p) => ({ x: p.y, y: p.x }), fromUV: (p) => ({ x: p.y, y: p.x }) },
  up: { toUV: (p) => ({ x: -p.y, y: p.x }), fromUV: (p) => ({ x: p.y, y: -p.x }) },
};

function boxToUV(box: Box, axis: Axis): { u0: number; u1: number; v0: number; v1: number } {
  const a = axis.toUV({ x: box.x, y: box.y });
  const b = axis.toUV({ x: box.x + box.width, y: box.y + box.height });
  return {
    u0: Math.min(a.x, b.x),
    u1: Math.max(a.x, b.x),
    v0: Math.min(a.y, b.y),
    v1: Math.max(a.y, b.y),
  };
}

const simplify = (points: Point[]): Point[] => {
  const out: Point[] = [];
  for (const p of points) {
    const last = out.at(-1);
    if (last && Math.abs(last.x - p.x) < 0.5 && Math.abs(last.y - p.y) < 0.5) continue;
    const before = out.at(-2);
    if (
      last &&
      before &&
      ((Math.abs(before.x - last.x) < 0.5 && Math.abs(last.x - p.x) < 0.5) ||
        (Math.abs(before.y - last.y) < 0.5 && Math.abs(last.y - p.y) < 0.5))
    ) {
      out[out.length - 1] = p;
      continue;
    }
    out.push(p);
  }
  return out;
};

const pathsBox = (paths: readonly (readonly Point[])[]): Box => {
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (const path of paths) {
    for (const p of path) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
};

// The routes of every bundle on the page (resolved nodes: lines with their
// ends where they are drawn). Deterministic: the same nodes give the same
// routes, whatever came before.
export function bundleRoutes(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  byId: ReadonlyMap<string, StyledNode> = new Map(nodes.map((node) => [node.id, node])),
): BundleResult {
  const result = emptyBundles();
  for (const [blockId, lines] of bundleMembers(nodes, byId)) {
    const source = byId.get(blockId);
    if (lines.length < 2 || !source || source.type === "line") continue;
    // (Links joined while someone took the settings away: the defaults.)
    const settings = source.bundle ?? NEW_BUNDLE;
    // Its links: the other end's node (an incoming link runs reversed).
    const links = lines.map((line) => {
      const reversed = line.startBinding?.nodeId !== blockId;
      const other = (reversed ? line.startBinding?.nodeId : line.endBinding?.nodeId) as string;
      return { line, target: byId.get(other) as StyledNode, reversed };
    });
    const s = nodeBounds(source);
    const sc = { x: s.x + s.width / 2, y: s.y + s.height / 2 };
    const metro = settings.mode === "metro";
    const radius = settings.elbow === "rounded" ? settings.radius : 0;
    const trunks: Trunk[] = [];
    const drawn: Point[][] = [];
    let handle: Point | null = null;
    // Each side has its own outward arm. A single averaged direction makes
    // links behind the block turn back through the other metro lanes.
    const arms = new Map<keyof typeof AXES, typeof links>();
    for (const link of links) {
      const target = nodeBounds(link.target);
      const dx = target.x + target.width / 2 - sc.x;
      const dy = target.y + target.height / 2 - sc.y;
      const direction =
        Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? "right" : "left") : dy >= 0 ? "down" : "up";
      const arm = arms.get(direction) ?? [];
      arm.push(link);
      arms.set(direction, arm);
    }
    for (const [direction, armLinks] of arms) {
      const axis = AXES[direction];
      const centres = armLinks.map(({ target }) => {
        const b = nodeBounds(target);
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      });
      const su = boxToUV(s, axis);
      const exit = { u: su.u1, v: (su.v0 + su.v1) / 2 };
      // Groups: the innermost container (else the outermost frame) of each
      // target, or a 60° sector.
      const groups = new Map<string, { key: string; members: typeof items }>();
      const boxes = armLinks.map((link) => boxToUV(nodeBounds(link.target), axis));
      const items = armLinks.map((link, i) => {
        const box = boxes[i] as ReturnType<typeof boxToUV>;
        const centreV = (box.v0 + box.v1) / 2;
        // Collinear targets need separate attachment slots too, otherwise
        // the final runs merge and the farther line passes through the
        // nearer link's lane.
        const aligned = boxes
          .map((other, index) => ({ other, index }))
          .filter(({ other }) => Math.abs((other.v0 + other.v1) / 2 - centreV) < 1);
        const slot = aligned.findIndex(({ index }) => index === i);
        const offset = metro ? (slot - (aligned.length - 1) / 2) * LANE : 0;
        const vc =
          centreV +
          Math.max(-(box.v1 - box.v0) / 2 + 4, Math.min((box.v1 - box.v0) / 2 - 4, offset));
        return { ...link, box, vc, centre: centres[i] as Point };
      });
      const sourceHolders = ancestors(tree, blockId);
      const sourceContainer = sourceHolders.find((id) => byId.get(id)?.type === "container");
      for (const item of items) {
        let key: string;
        if (settings.groupBy === "contour") {
          const holders = ancestors(tree, item.target.id);
          const targetContainer = holders.find((id) => byId.get(id)?.type === "container");
          key = targetContainer ?? holders.at(-1) ?? `own:${item.target.id}`;
          if (key === sourceContainer || key === sourceHolders.at(-1))
            key = `own:${item.target.id}`;
        } else {
          const angle = Math.atan2(item.centre.y - sc.y, item.centre.x - sc.x);
          key = `sector:${Math.floor((angle + Math.PI) / (Math.PI / 3))}`;
        }
        const group = groups.get(key) ?? { key, members: [] };
        group.members.push(item);
        groups.set(key, group);
      }
      const laid = [...groups.values()].map((group) => {
        const members = [...group.members].sort(
          (a, b) => a.vc - b.vc || a.line.id.localeCompare(b.line.id),
        );
        const vs = members.map((m) => m.vc);
        const median = vs[Math.floor((vs.length - 1) / 2)] as number;
        const holder = byId.get(group.key);
        return {
          members,
          v: members.length === 1 ? median : (Math.min(...vs) + Math.max(...vs)) / 2,
          uSub:
            Math.min(
              ...members.map((m) => m.box.u0),
              ...(holder && holder.type !== "line" ? [boxToUV(nodeBounds(holder), axis).u0] : []),
            ) - STUB,
        };
      });
      laid.sort((a, b) => a.v - b.v);
      const nearest = Math.min(...laid.map((g) => g.uSub));
      const delta = axis.toUV(settings.offset ?? { x: 0, y: 0 });
      // A moved trunk stays out of the block on every arm.
      const fork = Math.max(
        exit.u + STUB,
        exit.u + Math.max(STUB, Math.min(64, (nearest - exit.u) / 2)) + delta.x,
      );
      const spine = exit.v + delta.y;
      const lead = exit.u + Math.min(STUB, Math.abs(fork - exit.u) / 2);
      handle ??= axis.fromUV({ x: fork, y: spine });
      const ordered = laid.flatMap((group) => group.members.map((member) => ({ member, group })));
      const n = ordered.length;
      const uv = (points: { u: number; v: number }[]) =>
        simplify(points.map((p) => axis.fromUV({ x: p.u, y: p.v })));
      if (!metro) {
        // The head the arm's first link has at the block.
        const first = ordered[0]?.member;
        const head =
          first && (first.reversed ? first.line.style.endArrow : first.line.style.startArrow);
        trunks.push({
          points: uv([exit, { u: lead, v: exit.v }, { u: lead, v: spine }, { u: fork, v: spine }]),
          ...(head && head !== "none" && { arrow: head }),
        });
      }
      ordered.forEach(({ member, group }, k) => {
        const kg = group.members.indexOf(member);
        const m = group.members.length;
        const off = metro ? (k - (n - 1) / 2) * LANE : 0;
        const offIn = metro ? (kg - (m - 1) / 2) * LANE : 0;
        const straight = Math.abs(group.v - spine) < 1;
        const up = group.v < spine;
        const turn = fork + (straight ? 0 : up ? off : -off);
        const branchV = straight ? spine + off : group.v + offIn;
        const above = member.vc < branchV;
        const stubU = group.uSub + (metro ? (above ? offIn : -offIn) : 0);
        const end = { u: member.box.u0, v: member.vc };
        const ownBranch = [{ u: stubU, v: branchV }, { u: stubU, v: end.v }, end];
        // A shifted spine needs an orthogonal lead from the block. Parallel
        // lead turns keep the metro's lane order in either direction.
        const leadU = lead + (delta.y < 0 ? off : -off);
        const full = [
          { u: exit.u, v: exit.v + off },
          ...(delta.y === 0
            ? []
            : [
                { u: leadU, v: exit.v + off },
                { u: leadU, v: spine + off },
              ]),
          { u: turn, v: spine + off },
          { u: turn, v: branchV },
          ...ownBranch,
        ];
        // A bus: the link starts where it leaves the branch.
        const points = uv(metro ? full : ownBranch);
        const path = member.reversed ? [...points].reverse() : points;
        const fullPath = uv(full);
        result.paths.set(member.line.id, member.reversed ? fullPath.reverse() : fullPath);
        result.owners.set(member.line.id, blockId);
        drawn.push(fullPath);
        const first = path[0] as Point;
        const last = path.at(-1) as Point;
        result.lines.set(member.line.id, {
          x1: first.x,
          y1: first.y,
          x2: last.x,
          y2: last.y,
          points: path.slice(1, -1),
        });
        if (metro) result.casing.add(member.line.id);
      });
      if (!metro) {
        for (const group of laid) {
          trunks.push({
            points: uv([
              { u: fork, v: spine },
              { u: fork, v: group.v },
              { u: group.uSub, v: group.v },
            ]),
          });
        }
      }
    }
    const { style } = lines[0] as Line;
    result.bundles.set(blockId, {
      block: blockId,
      settings,
      members: lines.map((line) => line.id),
      bus: metro ? null : { trunks, color: style.strokeColor, width: style.strokeWidth, radius },
      handle: handle ?? sc,
      extent: pathsBox([...drawn, ...trunks.map((trunk) => trunk.points)]),
    });
  }
  return result;
}

// What a bundled link looks like on the canvas, from its own resolved line:
// its route, right-angled with the bundle's elbows; a bus's link in the bus's
// width and without the head it has at the block (the trunk draws it once).
export function bundledLine<T extends Line>(line: T, result: BundleResult): T {
  const route = result.lines.get(line.id);
  const bundle = route && result.bundles.get(result.owners.get(line.id) ?? "");
  if (!route || !bundle) return line;
  const style: NodeStyle = {
    ...line.style,
    routing: "orthogonal",
    radius: bundle.settings.elbow === "rounded" ? bundle.settings.radius : 0,
  };
  if (bundle.bus) {
    style.strokeWidth = bundle.bus.width;
    style[line.startBinding?.nodeId === bundle.block ? "startArrow" : "endArrow"] = "none";
  }
  return { ...line, ...route, style };
}

// --- picking ---

// The bundle whose route passes within `tolerance` of `p` (a bus's shared
// part included). `shared`: the routes without their last run (where the
// links reach their blocks) — the trunk a dragged line end is dropped on.
export function bundleAt(
  result: BundleResult,
  p: Point,
  tolerance: number,
  shared = false,
): string | null {
  for (const [id, points] of result.paths) {
    const end = shared ? Math.max(2, points.length - 1) : points.length;
    for (let i = 1; i < end; i++) {
      if (distanceToSegment(p, points[i - 1] as Point, points[i] as Point) <= tolerance) {
        return result.owners.get(id) ?? null;
      }
    }
  }
  return null;
}

const distanceTo = (path: readonly Point[], p: Point) => {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < path.length; i++) {
    best = Math.min(best, distanceToSegment(p, path[i - 1] as Point, path[i] as Point));
  }
  return best;
};

// The link of a bundle a second click picks: the one whose route (rounded as
// drawn) passes nearest to `p` — a metro's lanes are 5px apart, nearer than
// the usual hit tolerance. Where routes share a bus's trunk they are equally
// near: then the one whose own part (`own`: as drawn, from where it leaves
// the trunk) is nearest, so a click on the trunk picks the link branching
// off closest to it; then the first in z-order.
export function pickLink(
  result: BundleResult,
  block: string,
  p: Point,
  own: (id: string) => readonly Point[],
): string | null {
  const bundle = result.bundles.get(block);
  if (!bundle) return null;
  const radius = bundle.settings.elbow === "rounded" ? bundle.settings.radius : 0;
  let best: { id: string; full: number; own: number } | null = null;
  for (const id of bundle.members) {
    const full = distanceTo(roundedPolyline(result.paths.get(id) ?? [], radius), p);
    if (best && full > best.full + 0.5) continue;
    const mine = distanceTo(own(id), p);
    if (!best || full < best.full - 0.5 || mine < best.own) best = { id, full, own: mine };
  }
  return best?.id ?? null;
}

// The trunk moved by `delta` (world px) from `offset`, on the grid.
export function movedOffset(offset: Point | undefined, delta: Point, grid = GRID): Point {
  const at = offset ?? { x: 0, y: 0 };
  return {
    x: Math.round((at.x + delta.x) / grid) * grid + 0,
    y: Math.round((at.y + delta.y) / grid) * grid + 0,
  };
}
