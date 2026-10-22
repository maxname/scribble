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
// trunk leaves the block, groups beside its way take a run straight off it
// to each block, those ahead a branch from one spine (bundleRoutes). A «bus»
// draws the shared part once, in the links' colour and width, with no dots
// or counts (the links start where they leave it); in «metro» every link
// keeps its own lane, 5px apart, in an order where none crosses another
// («Толщина по числу связей»: the shared runs once, as thick as the links
// they carry). A link may stay in its bundle on its own route (`bundleFree`
// on the line, «Вести по пучку» off).
import { plural } from "@/lib/plural";
import { captionsBelow, containerTagBox } from "./container";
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
  // A metro draws its shared runs once, as thick as the links they carry
  // («Толщина по числу связей»).
  weighted: boolean;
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
  weighted: false,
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
    weighted: raw.weighted === true,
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
      // How many containers its links lead to.
      containers: number;
    }
  | {
      kind: "link";
      block: string;
      name: string;
      index: number;
      links: number;
      route: string;
      // Along the shared route («Вести по пучку»).
      follow: boolean;
    }
  | {
      kind: "lines";
      lines: number;
      name: string | null;
      // Which way they run at the block they share (none: «both»).
      way: "out" | "in" | "both";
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
      containers: whole.containers,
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
      follow: !first.bundleFree,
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
    way: !("block" in target)
      ? "both"
      : selected.every((node) => node.type === "line" && node.startBinding?.nodeId === target.block)
        ? "out"
        : selected.every((node) => node.type === "line" && node.endBinding?.nodeId === target.block)
          ? "in"
          : "both",
    reason: "reason" in target ? target.reason : null,
    mode: bundle?.settings.mode ?? null,
    autoCollect: bundle?.settings.autoCollect ?? false,
  };
}

// «из Kafka», «в Kafka», «у Kafka»: which way links run at their block.
export const WAY_WORDS = { out: "из", in: "в", both: "у" } as const;

const linksLabel = (n: number) => `${n} ${plural(n, ["связь", "связи", "связей"])}`;

// The panel's heading for what the selection is of bundles (the design's
// 5.9, 6.2–6.5): «Пучок связей» / «Шина · Kafka → 10 целей», «Связь» /
// «Kafka → billing · в пучке», «Связи» / «Выбрано 10 · все из Kafka». Null
// for a block, or lines that share no block.
export function bundleHeading(
  selection: BundleSelection | null | undefined,
): { title: string; caption: string } | null {
  if (!selection) return null;
  switch (selection.kind) {
    case "bundle": {
      const { name, links: n, way } = selection;
      const view = selection.settings.mode === "bus" ? "Шина" : "Метро";
      const route =
        way === "out"
          ? `${name} → ${n} ${plural(n, ["цель", "цели", "целей"])}`
          : way === "in"
            ? `${n} ${plural(n, ["источник", "источника", "источников"])} → ${name}`
            : `${name} · ${linksLabel(n)}`;
      return { title: "Пучок связей", caption: `${view} · ${route}` };
    }
    case "link":
      return { title: "Связь", caption: `${selection.route} · в пучке` };
    case "lines":
      return selection.name && selection.lines > 1
        ? {
            title: "Связи",
            caption: `Выбрано ${selection.lines} · все ${WAY_WORDS[selection.way]} ${selection.name}`,
          }
        : null;
    default:
      return null;
  }
}

// What a bundle's «Связи» says: «10 связей», «из», «3 контейнера» (a metro:
// «3 контура»; none: null).
export function bundleSummary(selection: Extract<BundleSelection, { kind: "bundle" }>): {
  count: string;
  way: string;
  containers: string | null;
} {
  const n = selection.containers;
  const words: [string, string, string] =
    selection.settings.mode === "metro"
      ? ["контур", "контура", "контуров"]
      : ["контейнер", "контейнера", "контейнеров"];
  return {
    count: linksLabel(selection.links),
    way: WAY_WORDS[selection.way],
    containers: n > 0 ? `${n} ${plural(n, words)}` : null,
  };
}

// The chip on a selected bundle: «пучок · 10 связей · шина» (lower case, as
// the design's 6.3–6.4 write it).
export function bundleChip(links: number, mode: BundleMode): string {
  const word = plural(links, ["связь", "связи", "связей"]);
  return `пучок · ${links} ${word} · ${mode === "bus" ? "шина" : "метро"}`;
}

// The band a selected bundle is outlined by (the design's 6.3–6.4): where its
// links run together out of the block — each route's first run, from the
// block to its first turn —, so the outline and its chip sit by the source,
// not over the targets. Null without routes.
export function bundleBand(
  bundle: Pick<Bundle, "members">,
  paths: ReadonlyMap<string, readonly Point[]>,
): Box | null {
  let band: Box | null = null;
  for (const id of bundle.members) {
    const path = paths.get(id);
    const [a, b] = path ?? [];
    if (!a || !b) continue;
    const run = {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.abs(b.x - a.x),
      height: Math.abs(b.y - a.y),
    };
    band = band
      ? {
          x: Math.min(band.x, run.x),
          y: Math.min(band.y, run.y),
          width: Math.max(band.x + band.width, run.x + run.width) - Math.min(band.x, run.x),
          height: Math.max(band.y + band.height, run.y + run.height) - Math.min(band.y, run.y),
        }
      : run;
  }
  return band;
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

// Where the hint's pill goes (its top-left, world px): under the block's
// container (else the block), 12px down, at the block's left (6.1).
export function hintSpot(block: Box, container: Box | null): Point {
  const under = container ?? block;
  return { x: block.x, y: under.y + under.height + 12 };
}

// The blocks to offer bundling for: blocks a bundle can gather at, without
// one and with the hint not closed, with three links or more in no bundle,
// two of which cross (`loose`: looseLinks) — the spec's rule («3 и более
// связей и хотя бы две из них пересекаются»; the text wins over the 6.1
// mockup, whose fan does not cross). Kept per block between calls:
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
// How far routes keep from a container's name or zone tag (world px).
const TAG_CLEAR = 6;
// How much wider a weighted bundle's shared run gets per link it carries
// beyond the first (world px), and the widest it gets.
const WEIGHT_STEP = 0.75;
const MAX_WEIGHT = 12;

// The width of a shared run carrying `count` links of width `width`
// («Толщина по числу связей»).
export const weightedWidth = (width: number, count: number): number =>
  Math.min(MAX_WEIGHT, width + Math.max(0, count - 1) * WEIGHT_STEP);

export interface BundledLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  points: Point[];
}

// A bus's shared part: from the block to the fork, a branch from the fork to
// a group, or a rail along a group beside the trunk; `arrow`: the head the
// links have at the block, drawn once where the trunk meets it; `width`: its
// own width (a weighted bundle: by the links it carries).
export interface Trunk {
  points: Point[];
  arrow?: ArrowHead;
  width?: number;
}

export interface Bundle {
  block: string;
  settings: BundleSettings;
  // Its links, in z-order (those with their own route too).
  members: string[];
  // How many containers its links lead to («· 3 контейнера»).
  containers: number;
  // A bus (or a weighted metro): its shared part, drawn once on the block's
  // view, in the colour and width of its first link.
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
type Direction = "right" | "left" | "down" | "up";

const AXES: Record<Direction, Axis> = {
  right: { toUV: (p) => ({ x: p.x, y: p.y }), fromUV: (p) => ({ x: p.x, y: p.y }) },
  left: { toUV: (p) => ({ x: -p.x, y: p.y }), fromUV: (p) => ({ x: -p.x, y: p.y }) },
  down: { toUV: (p) => ({ x: p.y, y: p.x }), fromUV: (p) => ({ x: p.y, y: p.x }) },
  up: { toUV: (p) => ({ x: -p.y, y: p.x }), fromUV: (p) => ({ x: p.y, y: -p.x }) },
};

type UVBox = { u0: number; u1: number; v0: number; v1: number };

function boxToUV(box: Box, axis: Axis): UVBox {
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

const unionBox = (boxes: readonly Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  };
};

// The side a box lies on from a point: the dominant axis of the way to its
// centre.
const directionTo = (from: Point, box: Box): Direction => {
  const dx = box.x + box.width / 2 - from.x;
  const dy = box.y + box.height / 2 - from.y;
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? "right" : "left") : dy >= 0 ? "down" : "up";
};

// What a run across the trunk must not go through: the blocks on the page
// (not frames, containers, zones or lines — those it may cross).
const isObstacle = (node: StyledNode) =>
  isBundleBlock(node.type) ||
  node.type === "datamodel" ||
  node.type === "sequence" ||
  node.type === "mindmap";

type Link = { line: Line; target: StyledNode; reversed: boolean };
type Member = Link & { box: UVBox; vc: number; uc: number };
type Group = { key: string; holder: Box | null; members: Member[] };

// The routes of every bundle on the page (resolved nodes: lines with their
// ends where they are drawn). Deterministic: the same nodes give the same
// routes, whatever came before.
//
// The links are grouped (by the container their block lies in, or by
// direction), and each group goes the way its box lies from the block — one
// arm per side. On an arm the trunk leaves the block's middle and runs out:
// groups across its way (their blocks one after another along it) take a run
// straight off the trunk to each block — or, when that would cut through
// another block, a rail outside their container —; the groups ahead are
// reached from one spine just short of the nearest of them, a branch to each
// group and a turn into each block. So the trunk never runs along a target
// container or through blocks, and every target has its own branch (the
// design's 6.3–6.4). In a metro the same ways hold every link in its own
// lane, ordered so none crosses another — the lanes ahead each turn once, in
// a column short of the nearest group, straight into their blocks, when that
// stays clear —; a weighted bundle draws the shared runs once, as thick as
// the links they carry. No run goes through or along a container's name or a
// zone's tag (TAG_CLEAR round them): drops slide along their block, rails move
// outwards.
export function bundleRoutes(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  byId: ReadonlyMap<string, StyledNode> = new Map(nodes.map((node) => [node.id, node])),
): BundleResult {
  const result = emptyBundles();
  let obstacles: StyledNode[] | null = null;
  const blocks = () => {
    obstacles ??= nodes.filter(isObstacle);
    return obstacles;
  };
  // Containers' names and zones' tags, with room round them: no run goes
  // through or along one (the design's 6.4: «Поиск и CRM» is never crossed).
  let tagged: Box[] | null = null;
  const tags = () => {
    // Names at the bottom where links come down onto the blocks (as drawn).
    const below = tagged ? null : captionsBelow(nodes, tree);
    tagged ??= nodes.flatMap((node) => {
      const box = node.type === "container" ? containerTagBox(node, !!below?.has(node.id)) : null;
      return box
        ? [
            {
              x: box.x - TAG_CLEAR,
              y: box.y - TAG_CLEAR,
              width: box.width + 2 * TAG_CLEAR,
              height: box.height + 2 * TAG_CLEAR,
            },
          ]
        : [];
    });
    return tagged;
  };
  for (const [blockId, lines] of bundleMembers(nodes, byId)) {
    const source = byId.get(blockId);
    if (lines.length < 2 || !source || source.type === "line") continue;
    // (Links joined while someone took the settings away: the defaults.)
    const settings = source.bundle ?? NEW_BUNDLE;
    const s = nodeBounds(source);
    const sc = { x: s.x + s.width / 2, y: s.y + s.height / 2 };
    const metro = settings.mode === "metro";
    // A shared part drawn once: a bus, or a metro weighted by its links.
    const weighted = metro && settings.weighted;
    const shared = !metro || weighted;
    const radius = settings.elbow === "rounded" ? settings.radius : 0;
    const { style } = lines[0] as Line;
    const width = (count: number) =>
      weighted ? { width: weightedWidth(style.strokeWidth, count) } : {};
    const trunks: Trunk[] = [];
    const drawn: Point[][] = [];
    let handle: Point | null = null;
    // Links with their own route («Вести по пучку» off) stay members.
    const links: Link[] = [];
    for (const line of lines) {
      result.owners.set(line.id, blockId);
      if (line.bundleFree) {
        result.paths.set(line.id, linePath(line));
        continue;
      }
      const reversed = line.startBinding?.nodeId !== blockId;
      const other = (reversed ? line.startBinding?.nodeId : line.endBinding?.nodeId) as string;
      links.push({ line, target: byId.get(other) as StyledNode, reversed });
    }
    // Groups: the innermost container (else the outermost frame) of each
    // target, or a 60° sector.
    const sourceHolders = ancestors(tree, blockId);
    const sourceContainer = sourceHolders.find((id) => byId.get(id)?.type === "container");
    const containers = new Set<string>();
    const grouped = new Map<string, Link[]>();
    for (const link of links) {
      const holders = ancestors(tree, link.target.id);
      const targetContainer = holders.find((id) => byId.get(id)?.type === "container");
      if (targetContainer) containers.add(targetContainer);
      let key: string;
      if (settings.groupBy === "contour") {
        key = targetContainer ?? holders.at(-1) ?? `own:${link.target.id}`;
        if (key === sourceContainer || key === sourceHolders.at(-1)) key = `own:${link.target.id}`;
      } else {
        const c = nodeBounds(link.target);
        const angle = Math.atan2(c.y + c.height / 2 - sc.y, c.x + c.width / 2 - sc.x);
        key = `sector:${Math.floor((angle + Math.PI) / (Math.PI / 3))}`;
      }
      const list = grouped.get(key) ?? [];
      list.push(link);
      grouped.set(key, list);
    }
    // Each group goes the way its box lies: one outward arm per side (a
    // single averaged direction makes links behind the block turn back
    // through the others).
    const arms = new Map<Direction, { key: string; holder: Box | null; links: Link[] }[]>();
    for (const [key, list] of grouped) {
      const holderNode = byId.get(key);
      const holder = holderNode && holderNode.type !== "line" ? nodeBounds(holderNode) : null;
      const box = holder ?? unionBox(list.map((link) => nodeBounds(link.target)));
      const direction = directionTo(sc, box);
      const arm = arms.get(direction) ?? [];
      arm.push({ key, holder, links: list });
      arms.set(direction, arm);
    }
    for (const [direction, armGroups] of arms) {
      const axis = AXES[direction];
      const su = boxToUV(s, axis);
      const exit = { u: su.u1, v: (su.v0 + su.v1) / 2 };
      const delta = axis.toUV(settings.offset ?? { x: 0, y: 0 });
      const spine = exit.v + delta.y;
      const armLinks = armGroups.flatMap((group) => group.links);
      const boxes = new Map(armLinks.map((link) => [link, boxToUV(nodeBounds(link.target), axis)]));
      const walls = blocks()
        .filter((node) => node.id !== blockId)
        .map((node) => ({ id: node.id, box: boxToUV(nodeBounds(node), axis) }));
      const labels = tags().map((box) => boxToUV(box, axis));
      const apart = (box: UVBox, u: number, a: number, b: number) =>
        u <= box.u0 + 0.5 ||
        u >= box.u1 - 0.5 ||
        Math.max(a, b) <= box.v0 + 0.5 ||
        Math.min(a, b) >= box.v1 - 0.5;
      // Whether a run across the trunk at `u` from `a` to `b` stays clear of
      // every block but its own, and of containers' names.
      const clear = (u: number, a: number, b: number, own: string) =>
        walls.every(({ id, box }) => id === own || apart(box, u, a, b)) &&
        labels.every((box) => apart(box, u, a, b));
      // Whether a run along the trunk at `v` from `a` to `b` does (its own
      // block's edge may be where it ends).
      const clearAlong = (v: number, a: number, b: number, own: string) =>
        walls.every(
          ({ id, box }) =>
            id === own ||
            v <= box.v0 + 0.5 ||
            v >= box.v1 - 0.5 ||
            Math.max(a, b) <= box.u0 + 0.5 ||
            Math.min(a, b) >= box.u1 - 0.5,
        ) &&
        labels.every(
          (box) =>
            v <= box.v0 + 0.5 ||
            v >= box.v1 - 0.5 ||
            Math.max(a, b) <= box.u0 + 0.5 ||
            Math.min(a, b) >= box.u1 - 0.5,
        );
      const groups: Group[] = armGroups.map(({ key, holder, links: list }) => ({
        key,
        holder,
        members: list.map((link) => {
          const box = boxes.get(link) as UVBox;
          const centreV = (box.v0 + box.v1) / 2;
          // Collinear targets need separate attachment slots too, otherwise
          // the final runs merge and the farther line passes through the
          // nearer link's lane.
          const aligned = armLinks.filter((other) => {
            const b = boxes.get(other) as UVBox;
            return Math.abs((b.v0 + b.v1) / 2 - centreV) < 1;
          });
          const slot = aligned.indexOf(link);
          const offset = metro && !shared ? (slot - (aligned.length - 1) / 2) * LANE : 0;
          const vc =
            centreV +
            Math.max(-(box.v1 - box.v0) / 2 + 4, Math.min((box.v1 - box.v0) / 2 - 4, offset));
          return { ...link, box, vc, uc: (box.u0 + box.u1) / 2 };
        }),
      }));
      // Where a run across the trunk meets a target: its centre, else the
      // nearest spot along it that no other block is in the way of.
      const dropAt = (member: Member, from: number, to: number) => {
        const { box } = member;
        const room = Math.min(6, (box.u1 - box.u0) / 2);
        const spots = [member.uc];
        for (let d = GRID / 2; d <= (box.u1 - box.u0) / 2; d += GRID / 2) {
          spots.push(member.uc - d, member.uc + d);
        }
        return (
          spots.find(
            (u) =>
              u >= box.u0 + room - 0.5 &&
              u <= box.u1 - room + 0.5 &&
              clear(u, from, to, member.target.id),
          ) ?? member.uc
        );
      };
      // Across or ahead: a group whose blocks follow one another along the
      // trunk, beside its way, is across it (a single block only when it
      // lies more beside than ahead and a run to it is clear).
      const across = (group: Group) => {
        const box = boxToUV(
          group.holder ?? unionBox(group.members.map((m) => nodeBounds(m.target))),
          axis,
        );
        if (box.v0 <= spine && box.v1 >= spine) return false;
        const us = group.members.map((m) => m.uc);
        const vs = group.members.map((m) => m.vc);
        if (group.members.length > 1) {
          return Math.max(...us) - Math.min(...us) > Math.max(...vs) - Math.min(...vs);
        }
        const [m] = group.members as [Member];
        const entry = m.vc > spine ? m.box.v0 : m.box.v1;
        return m.uc - exit.u <= Math.abs(m.vc - spine) && clear(m.uc, spine, entry, m.target.id);
      };
      const ahead: (Group & { v: number; uSub: number })[] = [];
      const beside: (Group & { side: 1 | -1; near: number })[] = [];
      for (const group of groups) {
        if (across(group)) {
          const box = boxToUV(
            group.holder ?? unionBox(group.members.map((m) => nodeBounds(m.target))),
            axis,
          );
          const side = box.v0 > spine ? 1 : -1;
          beside.push({
            ...group,
            members: [...group.members].sort(
              (a, b) => a.uc - b.uc || a.line.id.localeCompare(b.line.id),
            ),
            side,
            near: side > 0 ? box.v0 : box.v1,
          });
          continue;
        }
        const members = [...group.members].sort(
          (a, b) => a.vc - b.vc || a.line.id.localeCompare(b.line.id),
        );
        const vs = members.map((m) => m.vc);
        const median = vs[Math.floor((vs.length - 1) / 2)] as number;
        ahead.push({
          ...group,
          members,
          v: members.length === 1 ? median : (Math.min(...vs) + Math.max(...vs)) / 2,
          uSub:
            Math.min(
              ...members.map((m) => m.box.u0),
              ...(group.holder ? [boxToUV(group.holder, axis).u0] : []),
            ) - STUB,
        });
      }
      ahead.sort((a, b) => a.v - b.v);
      // Where a group across the trunk leaves it: just before its first block.
      const leave = (group: (typeof beside)[number]) =>
        Math.max(exit.u + STUB, (group.members[0] as Member).uc - STUB);
      beside.sort((a, b) => leave(a) - leave(b) || a.key.localeCompare(b.key));
      // The metro's lanes, top to bottom: the groups across on the near side
      // (the first to leave outermost), those ahead, those across on the far
      // side (the first to leave outermost again).
      const up = beside.filter((group) => group.side < 0);
      const down = beside.filter((group) => group.side > 0);
      const stackOf = (middle: readonly Member[]): Member[] => [
        ...up.flatMap((group) => group.members),
        ...middle,
        ...[...down].reverse().flatMap((group) => [...group.members].reverse()),
      ];
      let stack = stackOf(ahead.flatMap((group) => group.members));
      const n = stack.length;
      const lanesOf = (list: readonly Member[]) =>
        new Map(list.map((member, k) => [member, metro && !shared ? (k - (n - 1) / 2) * LANE : 0]));
      let laneOf = lanesOf(stack);
      // How each group across the trunk is reached (a bus: straight runs
      // when every one is clear, else a rail; its runs' spots).
      const plans = beside.map((group) => {
        const entryOf = (member: Member) => (group.side > 0 ? member.box.v0 : member.box.v1);
        // Outside the group, further out while its runs (a metro's lanes
        // stacked outwards) would go along a name or through a block.
        const lanes = metro && !shared ? group.members.length - 1 : 0;
        const far = Math.max(...group.members.map((member) => member.box.u1));
        let rail = group.near - group.side * STUB;
        for (
          let tries = 0;
          tries < 8 &&
          !Array.from({ length: lanes + 1 }, (_, i) => rail - group.side * i * LANE).every((v) =>
            clearAlong(v, exit.u, far, ""),
          );
          tries++
        ) {
          rail -= (group.side * GRID) / 2;
        }
        const drops = group.members.map((member) => dropAt(member, spine, entryOf(member)));
        const direct =
          shared &&
          group.members.every(
            (member, i) =>
              (drops[i] as number) >= exit.u + STUB &&
              clear(drops[i] as number, spine, entryOf(member), member.target.id),
          );
        return {
          group,
          entryOf,
          rail,
          direct,
          drops: direct
            ? drops
            : group.members.map((member) => dropAt(member, rail, entryOf(member))),
        };
      });
      // The spine just short of the nearest group ahead (a metro leaves room
      // for its lanes to turn); a moved trunk stays out of the block.
      const nearest = ahead.length > 0 ? Math.min(...ahead.map((g) => g.uSub)) : null;
      // A metro's lanes ahead as the design's 6.4 draws them: in the order of
      // their blocks across the trunk, each turns once — in a column just
      // short of the nearest group, those going up the topmost first, those
      // going down the bottommost first, so none crosses another — and runs
      // straight into its block's near side. When a run would cut through a
      // block or a container's name, or lanes would cross (blocks overlapping
      // across the trunk), the groups take their branches instead (below).
      let singles: Map<Member, { u: number; v: number }[]> | null = null;
      if (metro && !shared && nearest !== null) {
        const order = ahead
          .flatMap((group) => group.members)
          .sort((a, b) => a.vc - b.vc || a.line.id.localeCompare(b.line.id));
        const lanes = lanesOf(stackOf(order));
        const laneV = (member: Member) => spine + (lanes.get(member) ?? 0);
        const ups = order.filter((member) => member.vc < laneV(member) - 0.5);
        const downs = order.filter((member) => member.vc > laneV(member) + 0.5).reverse();
        const most = Math.max(ups.length, downs.length);
        const column = Math.max(exit.u + STUB + ((n - 1) / 2 + most) * LANE, nearest + delta.x);
        const turnOf = new Map<Member, number>();
        for (const list of [ups, downs]) {
          list.forEach((member, k) => {
            turnOf.set(member, column - (list.length - 1 - k) * LANE);
          });
        }
        const routes = new Map<Member, { u: number; v: number }[]>();
        let fits = true;
        for (const member of order) {
          const v = laneV(member);
          const turn = turnOf.get(member);
          const end = member.box.u0;
          if (turn === undefined) {
            routes.set(member, [{ u: end, v }]);
            fits &&= end > column && clearAlong(v, column, end, member.target.id);
            continue;
          }
          routes.set(member, [
            { u: turn, v },
            { u: turn, v: member.vc },
            { u: end, v: member.vc },
          ]);
          fits &&=
            end > turn &&
            clear(turn, v, member.vc, member.target.id) &&
            clearAlong(member.vc, turn, end, member.target.id);
        }
        const own = order.map((member) => {
          const v = laneV(member);
          return [{ u: column - most * LANE, v }, ...(routes.get(member) ?? [])].map((p) =>
            axis.fromUV({ x: p.u, y: p.v }),
          );
        });
        if (fits && !anyCross(own)) {
          singles = routes;
          stack = stackOf(order);
          laneOf = lanes;
        }
      }
      const reach = Math.max(
        exit.u + STUB,
        ...plans.flatMap((plan) => (plan.direct ? plan.drops : [leave(plan.group)])),
      );
      const fork = Math.max(
        exit.u + STUB,
        (nearest === null
          ? reach
          : nearest - (metro && !shared ? STUB + ((n - 1) / 2) * LANE : 0)) + delta.x,
      );
      const lead = exit.u + Math.min(STUB, Math.abs(fork - exit.u) / 2);
      handle ??= axis.fromUV({ x: fork, y: spine });
      const uv = (points: { u: number; v: number }[]) =>
        simplify(points.map((p) => axis.fromUV({ x: p.u, y: p.v })));
      // From the block to the spine's level, in a link's lane: the lead turns
      // when the trunk was moved off the block's middle (parallel lead turns
      // keep the metro's lane order either way).
      const prefix = (off: number) => {
        const leadU = lead + (delta.y < 0 ? off : -off);
        return [
          { u: exit.u, v: exit.v + off },
          ...(delta.y === 0
            ? []
            : [
                { u: leadU, v: exit.v + off },
                { u: leadU, v: spine + off },
              ]),
        ];
      };
      const place = (member: Member, full: { u: number; v: number }[], own: number) => {
        // A shared part drawn once: the link starts where it leaves it.
        const points = uv(shared ? full.slice(own) : full);
        const path = member.reversed ? [...points].reverse() : points;
        const fullPath = uv(full);
        result.paths.set(member.line.id, member.reversed ? [...fullPath].reverse() : fullPath);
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
        if (metro && !shared) result.casing.add(member.line.id);
      };
      if (shared && armLinks.length > 0) {
        // The head the arm's first link has at the block.
        const first = (stack[0] ?? armLinks[0]) as Link;
        const head = first.reversed ? first.line.style.endArrow : first.line.style.startArrow;
        const end = Math.max(nearest === null ? reach : fork, reach);
        trunks.push({
          points: uv([exit, { u: lead, v: exit.v }, { u: lead, v: spine }, { u: end, v: spine }]),
          ...(head && head !== "none" && { arrow: head }),
          ...width(armLinks.length),
        });
      }
      if (singles) {
        for (const [member, own] of singles) {
          place(member, [...prefix(laneOf.get(member) ?? 0), ...own], 0);
        }
      }
      // Ahead: the spine, a branch to each group, a turn into each block.
      (singles ? [] : ahead).forEach((group) => {
        const m = group.members.length;
        group.members.forEach((member, kg) => {
          const off = laneOf.get(member) ?? 0;
          const offIn = metro && !shared ? (kg - (m - 1) / 2) * LANE : 0;
          const straight = Math.abs(group.v - spine) < 1;
          const turn = fork + (straight ? 0 : group.v < spine ? off : -off);
          const branchV = straight ? spine + off : group.v + offIn;
          const above = member.vc < branchV;
          const stubU = Math.max(fork, group.uSub + (above ? offIn : -offIn));
          const end = { u: member.box.u0, v: member.vc };
          const own = [{ u: stubU, v: branchV }, { u: stubU, v: end.v }, end];
          const full = [
            ...prefix(off),
            { u: turn, v: spine + off },
            { u: turn, v: branchV },
            ...own,
          ];
          place(member, full, full.length - own.length);
        });
        if (shared) {
          trunks.push({
            points: uv([
              { u: fork, v: spine },
              { u: fork, v: group.v },
              { u: Math.max(fork, group.uSub), v: group.v },
            ]),
            ...width(m),
          });
        }
      });
      // Across: a run off the trunk to each block (a bus straight when clear,
      // else along a rail outside the group; a metro's lanes always by the
      // rail, the first to leave outermost and deepest).
      for (const { group, entryOf, rail, direct, drops } of plans) {
        if (direct) {
          group.members.forEach((member, i) => {
            const u = drops[i] as number;
            const own = [
              { u, v: spine },
              { u, v: entryOf(member) },
            ];
            place(member, [...prefix(0), ...own], prefix(0).length);
          });
          continue;
        }
        if (shared) {
          const from = leave(group);
          trunks.push({
            points: uv([
              { u: from, v: spine },
              { u: from, v: rail },
              { u: Math.max(from, ...drops), v: rail },
            ]),
            ...width(group.members.length),
          });
          group.members.forEach((member, i) => {
            const u = drops[i] as number;
            const own = [
              { u, v: rail },
              { u, v: entryOf(member) },
            ];
            const full = [...prefix(0), { u: from, v: spine }, { u: from, v: rail }, ...own];
            place(member, full, full.length - own.length);
          });
          continue;
        }
        const m = group.members.length;
        const base = Math.max(exit.u + STUB, leave(group) - (m - 1) * LANE);
        group.members.forEach((member, i) => {
          const off = laneOf.get(member) ?? 0;
          const turn = base + i * LANE;
          const depth = rail - group.side * i * LANE;
          const u = Math.max(turn, dropAt(member, depth, entryOf(member)));
          const full = [
            ...prefix(off),
            { u: turn, v: spine + off },
            { u: turn, v: depth },
            { u, v: depth },
            { u, v: entryOf(member) },
          ];
          place(member, full, 0);
        });
      }
    }
    result.bundles.set(blockId, {
      block: blockId,
      settings,
      members: lines.map((line) => line.id),
      containers: containers.size,
      bus: shared
        ? {
            trunks: trunks.filter((trunk) => trunk.points.length > 1),
            color: style.strokeColor,
            width: style.strokeWidth,
            radius,
          }
        : null,
      handle: handle ?? sc,
      extent:
        drawn.length + trunks.length > 0
          ? pathsBox([...drawn, ...trunks.map((trunk) => trunk.points)])
          : s,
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
