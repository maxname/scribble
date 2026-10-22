// Edge bundles (pure, the design's sheets 6.1–6.5): links that share a block
// laid along one route instead of each its own way. Not a new thing on the
// page: a line joins by naming the block in its own `bundle` field (the
// block may be either of its ends — links in and out, R5), and the block
// keeps only the settings (`bundle` on it: the view, the elbows, the
// grouping, where the trunk was moved), never a
// list — adding or taking out a link edits that line alone, so concurrent
// edits merge. The links are derived: the lines
// naming a block that is still at one of their ends, the other end on
// another node; fewer than two is no bundle. Stored lines never change: the
// route is derived here, and dropping the field gives each its own back.
// The targets are grouped by what holds them — a container, or a block drawn
// round them — (or by direction, 60° sectors from the block); one trunk goes
// towards most of them (only groups behind the block get an arm of their
// own), round blocks in its way: groups beside its way take a run straight
// off it to each block, those ahead a branch from one spine kept off their
// borders (bundleRoutes). A «bus» draws the shared part once, in the links'
// colour and width, no dots or count (the links start where they leave it;
// with rounded elbows every run curves off it — roundJunctions); in «metro»
// every link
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
  // A metro draws its shared runs once, as thick as the links they carry
  // («Толщина по числу связей»).
  weighted: boolean;
  // Where the trunk was moved (world px, on the grid); the ends stay.
  offset?: Point;
  // The bundle's own words («JDBC-шина»), drawn once on its shared trunk as
  // a line's label is (`Bundle.label`); absent: none.
  label?: string;
  // Where its words were dragged: the point on the shared runs their centre
  // sits on, relative to the block's centre (world px), and how far beside
  // the run (along its normal). Laid out on the stretch nearest that point
  // (placedLabel), so they stay on the trunk as routes change; absent: the
  // automatic place (labelStretch).
  labelAt?: BundleLabelAt;
}

export interface BundleLabelAt {
  x: number;
  y: number;
  offset: number;
}

// How long a bundle's words may be.
export const MAX_BUNDLE_LABEL = 200;

// What a new bundle starts with.
export const NEW_BUNDLE: BundleSettings = {
  mode: "bus",
  groupBy: "contour",
  elbow: "rounded",
  radius: BUNDLE_RADIUS,
  weighted: false,
};

const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T): T =>
  (list as readonly unknown[]).includes(value) ? (value as T) : fallback;

// A block's stored settings (untrusted). Older pages' «tree» is the bus;
// what is missing reads as those pages drew it (sharp elbows); membership
// lists of older versions are not read (the conversion moved them onto the
// lines: shared/page-bundles.ts), nor the closed hint's `hintOff` of the
// hint that is gone, nor `autoCollect` (links join only when selected).
export function parseBundle(value: unknown): BundleSettings | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const offset = raw.offset as Partial<Point> | null | undefined;
  const labelAt = raw.labelAt as Partial<BundleLabelAt> | null | undefined;
  const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
  const clamp = (n: number) => Math.max(-100000, Math.min(100000, n));
  return {
    mode: raw.mode === "tree" ? "bus" : oneOf(BUNDLE_MODES, raw.mode, "bus"),
    groupBy: oneOf(BUNDLE_GROUPS, raw.groupBy, "contour"),
    elbow: oneOf(BUNDLE_ELBOWS, raw.elbow, "sharp"),
    radius: finite(raw.radius)
      ? Math.max(0, Math.min(MAX_BUNDLE_RADIUS, raw.radius))
      : BUNDLE_RADIUS,
    weighted: raw.weighted === true,
    ...(offset &&
      finite(offset.x) &&
      finite(offset.y) && { offset: { x: clamp(offset.x), y: clamp(offset.y) } }),
    ...(typeof raw.label === "string" &&
      raw.label.trim() !== "" && { label: raw.label.slice(0, MAX_BUNDLE_LABEL) }),
    ...(labelAt &&
      finite(labelAt.x) &&
      finite(labelAt.y) && {
        labelAt: {
          x: clamp(labelAt.x),
          y: clamp(labelAt.y),
          offset: finite(labelAt.offset) ? Math.max(-1000, Math.min(1000, labelAt.offset)) : 0,
        },
      }),
  };
}

// A line's `bundleLabel` (untrusted): where its label was dragged while in
// its bundle (LineNode.bundleLabel).
export function parseBundleLabel(value: unknown): { t: number; offset: number } | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { t, offset } = value as Record<string, unknown>;
  if (typeof t !== "number" || !Number.isFinite(t)) return null;
  return {
    t: Math.max(0, Math.min(1, t)),
    offset:
      typeof offset === "number" && Number.isFinite(offset)
        ? Math.max(-1000, Math.min(1000, offset))
        : 0,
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
// one (the view picked in the mini bar over them), else a new bundle's.
export function gatherSettings(
  bundle: Pick<Bundle, "settings"> | undefined,
  patch: Partial<BundleSettings> = {},
): BundleSettings {
  return { ...(bundle?.settings ?? NEW_BUNDLE), ...patch };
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
// (at the block they share, or why not; the bundle there); a block with a
// bundle (its size: the menu selects or takes apart that bundle — a block's
// links are never gathered from the block, only as selected lines).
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
    }
  | { kind: "block"; links: number };

export function bundleSelection(
  result: BundleResult,
  selected: readonly StyledNode[],
  byId: ReadonlyMap<string, StyledNode>,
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
    return links > 0 ? { kind: "block", links } : null;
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

// --- crossings ---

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
  // view, in the colour and width of its first link (a weighted metro's
  // trunks carry their own width).
  bus: {
    trunks: Trunk[];
    color: string;
    width: number;
    radius: number;
  } | null;
  // Its own words (settings.label), drawn once on the shared trunk: on
  // `stretch`, `t` of the way along it and `offset` beside it, as a line's
  // label is on its path, on a patch of what is under it — by default the
  // middle of `auto` (the longest straight run of the trunk clear of runs
  // leaving it; a metro: of its middle lane), else (settings.labelAt) on the
  // one of `stretches` (all such runs) nearest where they were dragged;
  // `box`: about what they cover (counted in `extent` when there are
  // words); `centre`: the block's (what labelAt is relative to). `text` ""
  // without words (the stretch is where they are typed in); null with no
  // stretch.
  label: {
    text: string;
    stretch: [Point, Point];
    t: number;
    offset: number;
    box: Box;
    auto: [Point, Point];
    stretches: [Point, Point][];
    centre: Point;
  } | null;
  // Where the grip that moves the trunk sits (the main arm's fork).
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
// `holder`: the key of its group (a container, a block drawn round it, a
// frame), which its own last run may pass the border of.
type Member = Link & { box: UVBox; vc: number; uc: number; holder: string };
type Group = { key: string; holder: Box | null; members: Member[] };
type ArmGroup = { key: string; holder: Box | null; links: Link[] };
type UV = { u: number; v: number };

// How far the trunk and the spine are moved off a block in their way, at
// most (steps of half a grid step, each way).
const SHIFT_STEPS = 20;
// What a line label's patch adds round its words (world px, about).
const LABEL_PAD = 16;
// How far the trunk and the spine keep from blocks they pass (world px).
const WALL_CLEAR = GRID / 2;

const DIRECTIONS: readonly Direction[] = ["right", "left", "down", "up"];

const holds = (outer: Box, inner: Box) =>
  outer.x <= inner.x + 0.5 &&
  outer.y <= inner.y + 0.5 &&
  outer.x + outer.width >= inner.x + inner.width - 0.5 &&
  outer.y + outer.height >= inner.y + inner.height - 0.5;
const area = (box: Box) => box.width * box.height;

// The routes of every bundle on the page (resolved nodes: lines with their
// ends where they are drawn). Deterministic: the same nodes give the same
// routes, whatever came before.
//
// The links are grouped by what holds their blocks — the innermost container
// or block drawn round them (a big rectangle used as a contour reads as one),
// else the frame — or by direction. One trunk leaves the block towards the
// side most of them lie on; groups to the sides that lie wholly beyond the
// block's face join it, only those behind it get an arm of their own. On an
// arm the trunk leaves the block's middle and runs out: groups across its way
// (their blocks one after another along it) take a run straight off the
// trunk to each block — or, when that would cut through another block, a
// rail outside their holder —; the groups ahead are reached from one spine a
// stub short of the nearest holder's border (never on it: every target keeps
// a branch of a grid step at least outside it), a branch to each group and a
// short run into each block's facing side. The trunk and the spine go round
// blocks: while one is in their way they are moved off it, the spine towards
// the block, the trunk to either side (a jog by the block). A bus draws the
// shared part once, as wide as its links, with no dots or count (the spec:
// «одна линия, от неё отводы под прямым углом … толщина одинаковая»); with
// rounded elbows every place a run leaves it curves off it (roundJunctions,
// the design's 6.3); in a metro the
// same ways hold every link in its own lane, ordered so none crosses another
// — the lanes ahead each turn once, in a column short of the nearest group,
// straight into their blocks, when that stays clear —; a weighted bundle
// draws the shared runs once, as thick as the links they carry. No run goes
// through or along a container's name or a zone's tag (TAG_CLEAR round
// them): drops slide along their block, rails move outwards.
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
  // The blocks drawn round a node (whose box holds its box whole, on the
  // same sheet), innermost first: a big rectangle used as a contour.
  const enclosing = new Map<string, StyledNode[]>();
  const enclosersOf = (node: StyledNode): StyledNode[] => {
    const known = enclosing.get(node.id);
    if (known) return known;
    const box = nodeBounds(node);
    const sheet = ancestors(tree, node.id).at(-1);
    const found = blocks()
      .filter((other) => {
        if (other.id === node.id || !isBundleBlock(other.type)) return false;
        const outer = nodeBounds(other);
        return (
          area(outer) > area(box) && holds(outer, box) && ancestors(tree, other.id).at(-1) === sheet
        );
      })
      .sort((a, b) => area(nodeBounds(a)) - area(nodeBounds(b)) || a.id.localeCompare(b.id));
    enclosing.set(node.id, found);
    return found;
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
    // What holds a node: the innermost of its container and the blocks drawn
    // round it, else (null) only its sheet.
    const holderOf = (node: StyledNode): string | null => {
      const container = ancestors(tree, node.id).find((id) => byId.get(id)?.type === "container");
      const encloser = enclosersOf(node)[0];
      if (!container || !encloser) return container ?? encloser?.id ?? null;
      const containerNode = byId.get(container) as StyledNode;
      return area(nodeBounds(encloser)) < area(nodeBounds(containerNode)) ? encloser.id : container;
    };
    // The block itself never stands in the way of its own trunk, nor what
    // is drawn round it.
    const sourceEnclosers = new Set(enclosersOf(source).map((node) => node.id));
    const sourceHolders = ancestors(tree, blockId);
    const sourceHolder = holderOf(source);
    // Groups: what holds each target, or a 60° sector.
    const containers = new Set<string>();
    const grouped = new Map<string, Link[]>();
    for (const link of links) {
      let key: string;
      if (settings.groupBy === "contour") {
        const holder = holderOf(link.target);
        if (holder) containers.add(holder);
        key = holder ?? ancestors(tree, link.target.id).at(-1) ?? `own:${link.target.id}`;
        if (key === sourceHolder || key === sourceHolders.at(-1)) key = `own:${link.target.id}`;
      } else {
        const holder = holderOf(link.target);
        if (holder) containers.add(holder);
        const c = nodeBounds(link.target);
        const angle = Math.atan2(c.y + c.height / 2 - sc.y, c.x + c.width / 2 - sc.x);
        key = `sector:${Math.floor((angle + Math.PI) / (Math.PI / 3))}`;
      }
      const list = grouped.get(key) ?? [];
      list.push(link);
      grouped.set(key, list);
    }
    // Each group goes the way its box lies.
    const arms = new Map<Direction, ArmGroup[]>();
    const boxOf = (group: ArmGroup) =>
      group.holder ?? unionBox(group.links.map((link) => nodeBounds(link.target)));
    for (const [key, list] of grouped) {
      const holderNode = byId.get(key);
      const holder = holderNode && holderNode.type !== "line" ? nodeBounds(holderNode) : null;
      const group = { key, holder, links: list };
      const direction = directionTo(sc, boxOf(group));
      const arm = arms.get(direction) ?? [];
      arm.push(group);
      arms.set(direction, arm);
    }
    // One trunk: towards the side most links go to. Groups to the sides
    // that lie wholly beyond the block's face on that side join it (as
    // groups across its way or ahead); only those behind keep their own arm.
    const carried = (direction: Direction) =>
      (arms.get(direction) ?? []).reduce((n, group) => n + group.links.length, 0);
    const main = DIRECTIONS.reduce((best, d) => (carried(d) > carried(best) ? d : best));
    const mainFace = boxToUV(s, AXES[main]).u1;
    for (const direction of DIRECTIONS) {
      if (direction === main) continue;
      const list = arms.get(direction) ?? [];
      const joining = list.filter(
        (group) => boxToUV(boxOf(group), AXES[main]).u0 >= mainFace + 2 * STUB,
      );
      if (joining.length === 0) continue;
      arms.set(main, [...(arms.get(main) ?? []), ...joining]);
      const left = list.filter((group) => !joining.includes(group));
      if (left.length > 0) arms.set(direction, left);
      else arms.delete(direction);
    }
    for (const direction of [main, ...DIRECTIONS.filter((d) => d !== main)]) {
      const armGroups = arms.get(direction);
      if (!armGroups) continue;
      const axis = AXES[direction];
      const su = boxToUV(s, axis);
      const exit = { u: su.u1, v: (su.v0 + su.v1) / 2 };
      const moved = axis.toUV(settings.offset ?? { x: 0, y: 0 });
      const armLinks = armGroups.flatMap((group) => group.links);
      const boxes = new Map(armLinks.map((link) => [link, boxToUV(nodeBounds(link.target), axis)]));
      const walls = blocks()
        .filter((node) => node.id !== blockId && !sourceEnclosers.has(node.id))
        .map((node) => ({ id: node.id, box: boxToUV(nodeBounds(node), axis) }));
      const labels = tags().map((box) => boxToUV(box, axis));
      // (`pad`: how far a run keeps from blocks.)
      const apart = (box: UVBox, u: number, a: number, b: number, pad = 0) =>
        u <= box.u0 - pad + 0.5 ||
        u >= box.u1 + pad - 0.5 ||
        Math.max(a, b) <= box.v0 - pad + 0.5 ||
        Math.min(a, b) >= box.v1 + pad - 0.5;
      const apartAlong = (box: UVBox, v: number, a: number, b: number, pad = 0) =>
        v <= box.v0 - pad + 0.5 ||
        v >= box.v1 + pad - 0.5 ||
        Math.max(a, b) <= box.u0 - pad + 0.5 ||
        Math.min(a, b) >= box.u1 + pad - 0.5;
      // Whether a run across the trunk at `u` from `a` to `b` stays clear of
      // every block but its own (`own`: its block and what holds it), and of
      // containers' names.
      const clear = (u: number, a: number, b: number, own: readonly string[], pad = 0) =>
        walls.every(({ id, box }) => own.includes(id) || apart(box, u, a, b, pad)) &&
        labels.every((box) => apart(box, u, a, b));
      // Whether a run along the trunk at `v` from `a` to `b` does (its own
      // block's edge may be where it ends).
      const clearAlong = (v: number, a: number, b: number, own: readonly string[], pad = 0) =>
        walls.every(({ id, box }) => own.includes(id) || apartAlong(box, v, a, b, pad)) &&
        labels.every((box) => apartAlong(box, v, a, b));
      const ownOf = (member: Member) => [member.target.id, member.holder];
      // How long a bus's last run into a block must be for the link's words
      // (on their patch, a line label's: wrapped at 200px) to leave a grid
      // step of line showing on both sides; 0 without words or in a metro
      // (whose links are drawn whole).
      const labelRoom = (member: Member) => {
        const { text, style } = member.line;
        if (!shared || !text.trim()) return 0;
        const lines = text.split("\n");
        const along =
          direction === "left" || direction === "right"
            ? Math.min(200, Math.max(...lines.map((line) => line.length)) * style.fontSize * 0.62) +
              LABEL_PAD
            : lines.length * style.fontSize * 1.25 + LABEL_PAD;
        // (Rounded elbows take the start of the run for their arc.)
        return along + 2 * GRID + 2 * radius;
      };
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
          return { ...link, box, vc, uc: (box.u0 + box.u1) / 2, holder: key };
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
              clear(u, from, to, ownOf(member)),
          ) ?? member.uc
        );
      };
      // Where a bus's last run along the trunk meets a target from `from`:
      // at its middle, else the nearest level across it that no other block
      // is in the way of.
      const entryAt = (member: Member, from: number) => {
        const { box } = member;
        const levels = [member.vc];
        for (let d = GRID / 2; d <= (box.v1 - box.v0) / 2 - 4; d += GRID / 2) {
          levels.push(member.vc - d, member.vc + d);
        }
        return levels.find((v) => clearAlong(v, from, box.u0, ownOf(member))) ?? member.vc;
      };
      const n = armLinks.length;
      // The arm's routes with the trunk moved by `delta` (UV, as stored) and
      // the fork pulled back towards the block by `pull` (a block in the
      // spine's way). Nothing is written: `place` collects.
      const routeArm = (delta: Point, pull: number) => {
        const armTrunks: Trunk[] = [];
        // `path`: the link as drawn, from where it leaves the shared part.
        const placed: {
          id: string;
          path: Point[];
          full: Point[];
          reversed: boolean;
          casing: boolean;
        }[] = [];
        const spine = exit.v + delta.y;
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
          return m.uc - exit.u <= Math.abs(m.vc - spine) && clear(m.uc, spine, entry, ownOf(m));
        };
        const ahead: (Group & { v: number; uSub: number; border: number })[] = [];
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
          // The nearest border on the way in: its holder's, else its blocks'.
          const border = Math.min(
            ...members.map((m) => m.box.u0),
            ...(group.holder ? [boxToUV(group.holder, axis).u0] : []),
          );
          ahead.push({
            ...group,
            members,
            v: members.length === 1 ? median : (Math.min(...vs) + Math.max(...vs)) / 2,
            // A stub out of the border, further while a link's words need
            // room on its last run (all a bus draws of it).
            uSub: Math.min(
              border - STUB,
              ...members.map(
                (m) => Math.floor((m.box.u0 - labelRoom(m)) / (GRID / 2)) * (GRID / 2),
              ),
            ),
            border,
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
        const lanesOf = (list: readonly Member[]) =>
          new Map(
            list.map((member, k) => [member, metro && !shared ? (k - (n - 1) / 2) * LANE : 0]),
          );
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
              clearAlong(v, exit.u, far, []),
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
                clear(drops[i] as number, spine, entryOf(member), ownOf(member)),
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
        // The spine a stub short of the nearest group ahead (a metro leaves
        // room for its lanes to turn); a moved trunk stays out of the block,
        // and short of the borders ahead: every target keeps a branch of a
        // grid step at least outside its holder.
        const nearest = ahead.length > 0 ? Math.min(...ahead.map((g) => g.uSub)) : null;
        const border = ahead.length > 0 ? Math.min(...ahead.map((g) => g.border)) : null;
        const lanesRoom = metro && !shared ? STUB + ((n - 1) / 2) * LANE : 0;
        // A metro's lanes ahead as the design's 6.4 draws them: in the order of
        // their blocks across the trunk, each turns once — in a column just
        // short of the nearest group, those going up the topmost first, those
        // going down the bottommost first, so none crosses another — and runs
        // straight into its block's near side. When a run would cut through a
        // block or a container's name, or lanes would cross (blocks overlapping
        // across the trunk), the groups take their branches instead (below).
        let singles: Map<Member, UV[]> | null = null;
        if (metro && !shared && nearest !== null) {
          const order = ahead
            .flatMap((group) => group.members)
            .sort((a, b) => a.vc - b.vc || a.line.id.localeCompare(b.line.id));
          const lanes = lanesOf(stackOf(order));
          const laneV = (member: Member) => spine + (lanes.get(member) ?? 0);
          const ups = order.filter((member) => member.vc < laneV(member) - 0.5);
          const downs = order.filter((member) => member.vc > laneV(member) + 0.5).reverse();
          const most = Math.max(ups.length, downs.length);
          const column = Math.max(
            exit.u + STUB + ((n - 1) / 2 + most) * LANE,
            nearest + delta.x + pull,
          );
          const turnOf = new Map<Member, number>();
          for (const list of [ups, downs]) {
            list.forEach((member, k) => {
              turnOf.set(member, column - (list.length - 1 - k) * LANE);
            });
          }
          const routes = new Map<Member, UV[]>();
          let fits = true;
          for (const member of order) {
            const v = laneV(member);
            const turn = turnOf.get(member);
            const end = member.box.u0;
            if (turn === undefined) {
              routes.set(member, [{ u: end, v }]);
              fits &&= end > column && clearAlong(v, column, end, ownOf(member));
              continue;
            }
            routes.set(member, [
              { u: turn, v },
              { u: turn, v: member.vc },
              { u: end, v: member.vc },
            ]);
            fits &&=
              end > turn &&
              clear(turn, v, member.vc, ownOf(member)) &&
              clearAlong(member.vc, turn, end, ownOf(member));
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
        let fork = Math.max(
          exit.u + STUB,
          (nearest === null ? reach : nearest - lanesRoom) + delta.x,
        );
        if (border !== null) fork = Math.min(fork, border - GRID - lanesRoom);
        fork = Math.max(exit.u + STUB, fork + pull);
        const lead = exit.u + Math.min(STUB, Math.abs(fork - exit.u) / 2);
        const armHandle = axis.fromUV({ x: fork, y: spine });
        const uv = (points: UV[]) => simplify(points.map((p) => axis.fromUV({ x: p.u, y: p.v })));
        // From the block to the spine's level, in a link's lane: the lead turns
        // when the trunk was moved off the block's middle (parallel lead turns
        // keep the metro's lane order either way).
        const prefix = (off: number): UV[] => {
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
        const place = (member: Member, full: UV[], own: number) => {
          // A shared part drawn once: the link starts where it leaves it.
          // (Both from the block: reversed once the junctions are rounded.)
          placed.push({
            id: member.line.id,
            path: uv(shared ? full.slice(own) : full),
            full: uv(full),
            reversed: member.reversed,
            casing: metro && !shared,
          });
        };
        let mainTrunk: Point[] | null = null;
        if (shared && armLinks.length > 0) {
          // The head the arm's first link has at the block.
          const first = (stack[0] ?? armLinks[0]) as Link;
          const head = first.reversed ? first.line.style.endArrow : first.line.style.startArrow;
          const end = Math.max(nearest === null ? reach : fork, reach);
          mainTrunk = uv([
            exit,
            { u: lead, v: exit.v },
            { u: lead, v: spine },
            { u: end, v: spine },
          ]);
          armTrunks.push({
            points: mainTrunk,
            ...(head && head !== "none" && { arrow: head }),
            ...width(n),
          });
        }
        if (singles) {
          for (const [member, own] of singles) {
            place(member, [...prefix(laneOf.get(member) ?? 0), ...own], 0);
          }
        }
        // Ahead: the spine, a branch to each group, a short run into each
        // block's facing side (a bus: from a stretch of the spine — or of the
        // group's own one further in — along all of its blocks).
        (singles ? [] : ahead).forEach((group) => {
          const m = group.members.length;
          if (shared) {
            // The group's stretch: on the spine itself, or (a group further
            // in) its own one a stub short of it, reached at its end nearest
            // the trunk — one polyline, unless the trunk's level runs into
            // the group's middle. Groups whose border is the nearest (or a
            // stub or less further in) share the spine.
            const gu =
              group.border - (border ?? group.border) > STUB ? Math.max(fork, group.uSub) : fork;
            const entries = group.members.map((member) => entryAt(member, gu));
            const lo = Math.min(...entries);
            const hi = Math.max(...entries);
            const into = spine >= lo && spine <= hi;
            const near = into ? spine : spine < lo ? lo : hi;
            const far = spine < lo ? hi : lo;
            if (into) {
              if (gu > fork) {
                armTrunks.push({
                  points: uv([
                    { u: fork, v: spine },
                    { u: gu, v: spine },
                  ]),
                  ...width(m),
                });
              }
              armTrunks.push({
                points: uv([
                  { u: gu, v: lo },
                  { u: gu, v: hi },
                ]),
                ...width(m),
              });
            } else {
              armTrunks.push({
                points: uv([
                  { u: fork, v: spine },
                  { u: fork, v: near },
                  { u: gu, v: near },
                  { u: gu, v: far },
                ]),
                ...width(m),
              });
            }
            group.members.forEach((member, i) => {
              const v = entries[i] as number;
              const own = [
                { u: gu, v },
                { u: member.box.u0, v },
              ];
              const full = [
                ...prefix(0),
                { u: fork, v: spine },
                ...(gu > fork
                  ? [
                      { u: fork, v: near },
                      { u: gu, v: near },
                    ]
                  : []),
                ...own,
              ];
              place(member, full, full.length - own.length);
            });
            return;
          }
          group.members.forEach((member, kg) => {
            const off = laneOf.get(member) ?? 0;
            const offIn = (kg - (m - 1) / 2) * LANE;
            const straight = Math.abs(group.v - spine) < 1;
            const turn = fork + (straight ? 0 : group.v < spine ? off : -off);
            const branchV = straight ? spine + off : group.v + offIn;
            const above = member.vc < branchV;
            const stubU = Math.max(fork, group.uSub + (above ? offIn : -offIn));
            const end = { u: member.box.u0, v: member.vc };
            const full = [
              ...prefix(off),
              { u: turn, v: spine + off },
              { u: turn, v: branchV },
              { u: stubU, v: branchV },
              { u: stubU, v: end.v },
              end,
            ];
            place(member, full, 0);
          });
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
            armTrunks.push({
              points: uv([
                { u: from, v: spine },
                { u: from, v: rail },
                { u: Math.max(from, ...drops), v: rail },
              ]),
              ...width(group.members.length),
            });
            // A drop moved back along its block (another block in the way of
            // its middle) can lie before the rail's turn: the rail reaches
            // back to it too, else its run would start off the bus.
            const back = Math.min(...drops);
            if (back < from) {
              armTrunks.push({
                points: uv([
                  { u: from, v: rail },
                  { u: back, v: rail },
                ]),
                ...width(group.members.length),
              });
            }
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
        return {
          trunks: armTrunks,
          placed,
          handle: armHandle,
          fork,
          spine,
          lead,
          // How far the spine reaches across the trunk (at the fork).
          span:
            !singles && ahead.length > 0
              ? ([
                  Math.min(spine, ...ahead.flatMap((g) => [g.v, ...g.members.map((m) => m.vc)])),
                  Math.max(spine, ...ahead.flatMap((g) => [g.v, ...g.members.map((m) => m.vc)])),
                ] as const)
              : null,
        };
      };
      let plan = routeArm(moved, 0);
      // Round a block in the way: the trunk (with its lead off the block)
      // and the spine must stay clear of every block but the bundle's own
      // and what is drawn round it; else the nearest clear place — the trunk
      // moved to either side, the spine pulled towards the block — is taken.
      const band = metro && !shared ? ((n - 1) / 2) * LANE : 0;
      const free = (spine: number, fork: number, span: readonly [number, number] | null) => {
        const lead = exit.u + Math.min(STUB, Math.abs(fork - exit.u) / 2);
        const levels = band > 0 ? [spine - band, spine, spine + band] : [spine];
        if (spine !== exit.v && !clear(lead, exit.v, spine, [], WALL_CLEAR)) return false;
        const from = spine !== exit.v ? lead : exit.u;
        if (!levels.every((v) => clearAlong(v, from, fork, [], WALL_CLEAR))) return false;
        return (
          !span ||
          clear(
            fork,
            Math.min(span[0], spine - band),
            Math.max(span[1], spine + band),
            [],
            WALL_CLEAR,
          )
        );
      };
      if (!free(plan.spine, plan.fork, plan.span)) {
        const candidates: { dv: number; du: number }[] = [];
        for (let i = 0; i <= SHIFT_STEPS; i++) {
          const du = -i * (GRID / 2);
          if (plan.fork + du < exit.u + STUB) break;
          for (let j = 0; j <= SHIFT_STEPS; j++) {
            for (const dv of j === 0 ? [0] : [j * (GRID / 2), -j * (GRID / 2)]) {
              if (i > 0 || j > 0) candidates.push({ dv, du });
            }
          }
        }
        candidates.sort(
          (a, b) => Math.abs(a.dv) + Math.abs(a.du) - Math.abs(b.dv) - Math.abs(b.du),
        );
        const shift = candidates.find(({ dv, du }) =>
          free(plan.spine + dv, plan.fork + du, plan.span),
        );
        if (shift) plan = routeArm({ x: moved.x, y: moved.y + shift.dv }, shift.du);
      }
      handle ??= plan.handle;
      // Rounded elbows: every run leaving the shared part curves off it.
      const rounded =
        shared && radius > 0
          ? roundJunctions(
              plan.trunks,
              plan.placed.map((route) => route.path),
              radius,
            )
          : { trunks: plan.trunks, owns: plan.placed.map((route) => route.path) };
      trunks.push(...rounded.trunks);
      plan.placed.forEach((route, k) => {
        const own = rounded.owns[k] as Point[];
        const path = route.reversed ? [...own].reverse() : own;
        const full = route.reversed ? [...route.full].reverse() : route.full;
        result.paths.set(route.id, full);
        drawn.push(full);
        const first = path[0] as Point;
        const last = path.at(-1) as Point;
        result.lines.set(route.id, {
          x1: first.x,
          y1: first.y,
          x2: last.x,
          y2: last.y,
          points: path.slice(1, -1),
        });
        if (route.casing) result.casing.add(route.id);
      });
    }
    // The bundle's words: on the longest free stretch of its shared trunk
    // (a metro: of its middle lane), as a line's label is placed.
    const owns = links.flatMap((link) => {
      const own = result.lines.get(link.line.id);
      return own ? [[{ x: own.x1, y: own.y1 }, ...own.points, { x: own.x2, y: own.y2 }]] : [];
    });
    // (Found without words too: where they are typed when first added.)
    const text = settings.label ?? "";
    // Room for the words (on their patch) and a grid step of line each side,
    // the elbows' arcs too.
    const words = text ? bundleLabelBox(text, sc, style.fontSize, style.lineHeight).width : 0;
    const runs = shared ? trunks.map((trunk) => trunk.points) : [];
    const ownRuns = shared ? owns : [];
    const lanes = shared ? [] : drawn;
    const auto = labelStretch(
      runs,
      ownRuns,
      lanes,
      Math.max(words, 2 * GRID) + 2 * GRID + 2 * radius,
    );
    const stretches = auto ? labelStretches(runs, ownRuns, lanes) : [];
    const placed = auto ? placedLabel(auto, stretches, sc, settings.labelAt) : null;
    const label =
      auto && placed
        ? {
            text,
            ...placed,
            box: bundleLabelBox(
              text,
              labelCentre(placed.stretch, placed.t, placed.offset),
              style.fontSize,
              style.lineHeight,
            ),
            auto,
            stretches,
            centre: sc,
          }
        : null;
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
      label,
      handle: handle ?? sc,
      extent:
        drawn.length + trunks.length > 0
          ? unionBox([
              pathsBox([...drawn, ...trunks.map((trunk) => trunk.points)]),
              ...(label?.text ? [label.box] : []),
            ])
          : s,
    });
  }
  return result;
}

// --- crossings ---

const TRUNK_MARK = "\u0000trunk:";
// The id a bus's shared run goes by among the lines crossings are found on.
export const trunkLineId = (block: string, index: number) => `${block}${TRUNK_MARK}${index}`;

// The lines crossings are found on (jumps.ts LineCrossings / lineGaps): the
// page's lines as drawn (bundled links: their own parts, a metro's lanes)
// and every bus's shared runs (`bus.trunks`, by index: trunkLineId) as lines
// of their own, in the links' style and each run's width. A bundle stands in
// the z-order where its topmost link is (its runs right after it; with none
// of its links among `nodes`, right after its block): lines above it pass
// over its runs, which fade there as a line does, and its runs pass over the
// lines below. `group` (crossingGroup) keeps a bundle's runs and links from
// fading under one another.
export function crossingLines(
  nodes: readonly StyledNode[],
  result: BundleResult,
): readonly StyledNode[] {
  if (result.bundles.size === 0) return nodes;
  const anchor = new Map<string, number>();
  nodes.forEach((node, i) => {
    const block =
      node.type === "line"
        ? result.owners.get(node.id)
        : result.bundles.has(node.id)
          ? node.id
          : undefined;
    if (!block) return;
    const known = anchor.get(block);
    // A link outranks the block; a later link an earlier one.
    const isLink = node.type === "line";
    const knownIsLink = known !== undefined && nodes[known]?.type === "line";
    if (known === undefined || isLink || !knownIsLink) anchor.set(block, i);
  });
  const after = new Map<number, StyledNode[]>();
  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (const [block, i] of anchor) {
    const bundle = result.bundles.get(block);
    const link = bundle?.members.map((id) => byId.get(id)).find(Boolean);
    const style = link?.style ?? nodes[i]?.style;
    if (!bundle?.bus || !style) continue;
    const runs = bundle.bus.trunks.flatMap((trunk, index): StyledNode[] =>
      trunk.points.length < 2
        ? []
        : [
            {
              id: trunkLineId(block, index),
              type: "line",
              x1: (trunk.points[0] as Point).x,
              y1: (trunk.points[0] as Point).y,
              x2: (trunk.points.at(-1) as Point).x,
              y2: (trunk.points.at(-1) as Point).y,
              points: trunk.points.slice(1, -1),
              startBinding: null,
              endBinding: null,
              text: "",
              style: {
                ...style,
                routing: "straight",
                strokeWidth: trunk.width ?? bundle.bus?.width ?? style.strokeWidth,
              },
            } as StyledNode,
          ],
    );
    after.set(i, [...(after.get(i) ?? []), ...runs]);
  }
  if (after.size === 0) return nodes;
  return nodes.flatMap((node, i) => [node, ...(after.get(i) ?? [])]);
}

// Which bundle a line crossings are found on belongs to (a link, a shared
// run), for `crossingLines`' group; undefined for other lines.
export function crossingGroup(result: BundleResult): (line: StyledNode) => string | undefined {
  return (line) => {
    const owner = result.owners.get(line.id);
    if (owner) return owner;
    const at = line.id.indexOf(TRUNK_MARK);
    return at > 0 ? line.id.slice(0, at) : undefined;
  };
}

// --- the bundle's words ---

// Where a bundle's words go: the longest straight stretch of its shared runs
// (`runs`: a bus's trunk pieces and patches) between the places other runs
// (`runs` and the links' own parts, `owns`) start or end on it — so not over
// a fork, a leave-off or an arc —, the trunk out of the block (`runs[0]`)
// first while its longest is `room` long at least; without shared runs, the
// longest run of the middle one of `lanes` (a metro's routes, side by side
// there) but its last, into its block. Null when there is none.
export function labelStretch(
  runs: readonly (readonly Point[])[],
  owns: readonly (readonly Point[])[],
  lanes: readonly (readonly Point[])[],
  room = 0,
): [Point, Point] | null {
  // The longest of `stretches` (ties: the first).
  const longest = (stretches: readonly [Point, Point][]) => {
    let best: [Point, Point] | null = null;
    for (const stretch of stretches) {
      if (!best || gap(...stretch) > gap(...best) + 0.5) best = stretch;
    }
    return best;
  };
  if (runs.length > 0) {
    const free = freeStretches(runs, owns);
    const first = longest(free(runs[0] as Point[]));
    if (first && gap(...first) >= room) return first;
    return longest(runs.flatMap(free));
  }
  return longest(laneStretches(lanes));
}

// A shared run's free stretches: its segments cut where other runs (`runs`,
// `owns`) start or end on them.
function freeStretches(
  runs: readonly (readonly Point[])[],
  owns: readonly (readonly Point[])[],
): (run: readonly Point[]) => [Point, Point][] {
  const ends = [...runs, ...owns].flatMap((run) =>
    run.length > 1 ? [run[0] as Point, run.at(-1) as Point] : [],
  );
  return (run) =>
    run.slice(1).flatMap((b, i) => {
      const a = run[i] as Point;
      const way = unitTo(a, b);
      const cuts = [0, gap(a, b)];
      for (const p of ends) {
        if (distanceToSegment(p, a, b) < NEAR) {
          cuts.push(dot({ x: p.x - a.x, y: p.y - a.y }, way));
        }
      }
      cuts.sort((x, y) => x - y);
      return cuts
        .slice(1)
        .map((cut, k): [Point, Point] => [step(a, way, cuts[k] as number), step(a, way, cut)]);
    });
}

// The middle lane's runs but its last (into its block).
function laneStretches(lanes: readonly (readonly Point[])[]): [Point, Point][] {
  const lane = lanes[Math.floor((lanes.length - 1) / 2)];
  if (!lane || lane.length < 2) return [];
  const inner = lane.length > 2 ? lane.slice(0, -1) : lane;
  return inner.slice(1).map((b, i): [Point, Point] => [inner[i] as Point, b]);
}

// Every stretch a bundle's words may be dragged along (labelStretch's
// candidates, the shortest left out): the shared runs' free stretches, else
// the middle lane's runs.
export function labelStretches(
  runs: readonly (readonly Point[])[],
  owns: readonly (readonly Point[])[],
  lanes: readonly (readonly Point[])[],
): [Point, Point][] {
  const all = runs.length > 0 ? runs.flatMap(freeStretches(runs, owns)) : laneStretches(lanes);
  return all.filter(([a, b]) => gap(a, b) >= MIN_LABEL_STRETCH);
}

// Shorter stretches (the arcs' patches, cuts between close forks) take no
// words.
const MIN_LABEL_STRETCH = GRID;

// Where a bundle's words sit: the middle of `auto`, or (`at`, relative to
// `centre`) the place on the nearest of `stretches` — clamped to it — with
// its stored offset.
export function placedLabel(
  auto: [Point, Point],
  stretches: readonly [Point, Point][],
  centre: Point,
  at: BundleLabelAt | undefined,
): { stretch: [Point, Point]; t: number; offset: number } {
  if (!at) return { stretch: auto, t: 0.5, offset: 0 };
  const p = { x: centre.x + at.x, y: centre.y + at.y };
  const near = nearestStretch(stretches.length > 0 ? stretches : [auto], p);
  return { stretch: near.stretch, t: near.t, offset: at.offset };
}

// The stretch passing nearest `p` (ties: the first) and where along it (0..1).
export function nearestStretch(
  stretches: readonly [Point, Point][],
  p: Point,
): { stretch: [Point, Point]; t: number; distance: number } {
  let best = {
    stretch: stretches[0] as [Point, Point],
    t: 0.5,
    distance: Number.POSITIVE_INFINITY,
  };
  for (const stretch of stretches) {
    const [a, b] = stretch;
    const l = gap(a, b);
    const t =
      l === 0
        ? 0.5
        : Math.max(0, Math.min(1, dot({ x: p.x - a.x, y: p.y - a.y }, unitTo(a, b)) / l));
    const distance = gap(p, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    if (distance < best.distance - 1e-9) best = { stretch, t, distance };
  }
  return best;
}

// The centre of words `t` of the way along `stretch` and `offset` beside it
// (along its normal, as text.ts lineLabelBox).
export function labelCentre(stretch: readonly [Point, Point], t: number, offset: number): Point {
  const [a, b] = stretch;
  const l = gap(a, b);
  const normal = l === 0 ? { x: 0, y: -1 } : { x: -(b.y - a.y) / l, y: (b.x - a.x) / l };
  return {
    x: a.x + (b.x - a.x) * t + normal.x * offset,
    y: a.y + (b.y - a.y) * t + normal.y * offset,
  };
}

// About what a bundle's words cover centred on `middle` (world px): wrapped
// as a line's label is (LINE_LABEL_WIDTH), on its patch.
export function bundleLabelBox(
  text: string,
  middle: Point,
  fontSize: number,
  lineHeight: number,
): Box {
  const lines = text.split("\n");
  const width = Math.min(200, Math.max(...lines.map((line) => line.length)) * fontSize * 0.62);
  const height = lines.length * fontSize * lineHeight;
  return {
    x: middle.x - width / 2 - LABEL_PAD / 2,
    y: middle.y - height / 2 - LABEL_PAD / 2,
    width: width + LABEL_PAD,
    height: height + LABEL_PAD,
  };
}

// The id the bundle's words go by while drawn and edited (never stored).
export const bundleLabelId = (block: string) => `${block}\u0000label`;

// The bundle's words as a line's label (a line along `stretch`, labelled at
// its middle, in the style of the bundle's first link) — what the view draws
// and the field edits (`text`: what it holds, else the words stored). Null
// with no stretch for them.
export function bundleLabelLine(
  bundle: Bundle,
  link: StyledNode | undefined,
  text = bundle.label?.text ?? "",
): StyledNode | null {
  if (!bundle.label || link?.type !== "line") return null;
  const [a, b] = bundle.label.stretch;
  const { bundle: _member, bundleFree: _free, ...rest } = link;
  return {
    ...rest,
    id: bundleLabelId(bundle.block),
    x1: a.x,
    y1: a.y,
    x2: b.x,
    y2: b.y,
    points: [],
    startBinding: null,
    endBinding: null,
    style: { ...link.style, routing: "straight" },
    text,
    labelT: bundle.label.t,
    labelOffset: bundle.label.offset,
  } as StyledNode;
}

// --- rounded junctions ---

const NEAR = 0.5;
const samePoint = (a: Point, b: Point) => Math.abs(a.x - b.x) < NEAR && Math.abs(a.y - b.y) < NEAR;
const gap = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const unitTo = (a: Point, b: Point): Point => {
  const l = gap(a, b);
  return l === 0 ? { x: 0, y: 0 } : { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
};
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const step = (p: Point, d: Point, t: number): Point => ({ x: p.x + d.x * t, y: p.y + d.y * t });

// A bus with rounded elbows (the spec: «отводы острые или скруглённые с
// радиусом»; the design's 6.3): every run that leaves the shared part — a
// link's own part (`owns`, from where it leaves, towards its block) or a
// branch of the trunk — curves off it instead of meeting it in a square T.
// Such a run starts `2t` further on (t ≤ radius, less where runs are short)
// and a three-point patch [2t back along the run it leaves, the junction, 2t
// along the new run] is added to the trunks, which the view rounds with the
// bundle's radius into an arc of `t`; a run that ends where all leaving it
// turn stops `t` short, where the arcs begin. Runs leaving one spot both
// ways (the trunk into the middle of a group's spine) start past their arcs
// too, so the spine is cut there and the two arcs fork off the trunk's end
// as the design's 6.3 draws it — no spine running on between them (a «)»);
// a run going straight on where the trunk turns gets the straight
// piece the trunk's rounded corner leaves out. Pure: nothing passed in is
// changed.
export function roundJunctions(
  trunks: readonly Trunk[],
  owns: readonly (readonly Point[])[],
  radius: number,
): { trunks: Trunk[]; owns: Point[][] } {
  const pieces: Trunk[] = trunks
    .filter((trunk) => trunk.points.length > 1)
    .map((trunk) => ({ ...trunk, points: [...trunk.points] }));
  const ownList = owns.map((own) => [...own]);
  if (radius <= 0) return { trunks: pieces, owns: ownList };
  const onPiece = (p: Point, piece: Trunk) =>
    piece.points.some(
      (q, i) => i > 0 && distanceToSegment(p, piece.points[i - 1] as Point, q) < NEAR,
    );
  // A run drawn whole over others (a group's stretch of the spine lying on
  // the spine's halves, across the trunk's end) adds no line: it goes, so it
  // does not run on through a fork between the arcs.
  const covered = (piece: Trunk) =>
    piece.points.every((b, i) => {
      if (i === 0) return true;
      const a = piece.points[i - 1] as Point;
      const steps = Math.max(1, Math.ceil(gap(a, b) / 4));
      for (let j = 0; j <= steps; j++) {
        const p = step(a, unitTo(a, b), (gap(a, b) * j) / steps);
        if (!pieces.some((other) => other !== piece && onPiece(p, other))) return false;
      }
      return true;
    });
  for (const piece of [...pieces]) {
    if (!piece.arrow && covered(piece)) pieces.splice(pieces.indexOf(piece), 1);
  }
  // A run ending inside a free-standing run across it (the trunk into the
  // middle of a group's stretch): that one is split there into two leaving
  // the junction, so both curve off the end.
  for (const piece of [...pieces]) {
    const end = piece.points.at(-1) as Point;
    const into = unitTo(piece.points.at(-2) as Point, end);
    for (const other of pieces) {
      if (other === piece || other.arrow) continue;
      const k = other.points.findIndex(
        (q, i) =>
          i > 0 &&
          !samePoint(q, end) &&
          !samePoint(other.points[i - 1] as Point, end) &&
          distanceToSegment(end, other.points[i - 1] as Point, q) < NEAR,
      );
      if (k < 0) continue;
      const across = unitTo(other.points[k - 1] as Point, other.points[k] as Point);
      if (Math.abs(dot(into, across)) > 0.01) continue;
      if (pieces.some((p) => p !== other && onPiece(other.points[0] as Point, p))) continue;
      pieces.splice(
        pieces.indexOf(other),
        1,
        { ...other, points: [...other.points.slice(0, k), end].reverse() },
        { ...other, points: [end, ...other.points.slice(k)] },
      );
      break;
    }
  }
  // Every piece runs away from the block, as the links' own parts do: a
  // piece reached at its end is turned round. (A spine stopping where the
  // trunk runs into it would otherwise end at the junction, and a link going
  // straight on from the trunk would curve off that spine's end instead —
  // its arc and the trunk's end not meeting: a break in the drawn bus.) The
  // first piece is the one with an end nothing else touches (the block's).
  const touches = (p: Point, except: Trunk) =>
    pieces.some((other) => other !== except && onPiece(p, other)) ||
    ownList.some((own) => own.some((q) => samePoint(p, q)));
  const root = pieces.find(
    (piece) =>
      !touches(piece.points[0] as Point, piece) || !touches(piece.points.at(-1) as Point, piece),
  );
  if (root) {
    if (touches(root.points[0] as Point, root)) root.points.reverse();
    const reached = new Set<Trunk>([root]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const piece of pieces) {
        if (reached.has(piece)) continue;
        const on = (p: Point) => [...reached].some((other) => onPiece(p, other));
        if (on(piece.points[0] as Point)) {
          reached.add(piece);
          grew = true;
        } else if (!piece.arrow && on(piece.points.at(-1) as Point)) {
          piece.points.reverse();
          reached.add(piece);
          grew = true;
        }
      }
    }
  }
  // A run leaving a piece's corner the other way from where the piece turns
  // (the trunk turning up into the spine, a run going down from there): the
  // piece is cut at that corner, so both ways leave its end alike — a fork,
  // as where the trunk runs into the middle of the spine — instead of the
  // run's arc reaching back over the piece's own rounded corner.
  for (const { points } of [
    ...pieces.map((piece) => ({ points: piece.points })),
    ...ownList.map((points) => ({ points })),
  ]) {
    if (points.length < 2) continue;
    const start = points[0] as Point;
    const way = unitTo(start, points[1] as Point);
    for (const piece of pieces) {
      if (piece.points === points) continue;
      const pp = piece.points;
      const k = pp.findIndex((q, i) => i > 0 && i < pp.length - 1 && samePoint(q, start));
      if (k < 0) continue;
      const on = unitTo(pp[k] as Point, pp[k + 1] as Point);
      if (dot(on, way) > -0.99) continue;
      // (The head at the block stays with the part that starts there.)
      const { arrow: _head, ...rest } = piece;
      pieces.splice(
        pieces.indexOf(piece),
        1,
        { ...piece, points: pp.slice(0, k + 1) },
        { ...rest, points: pp.slice(k) },
      );
      break;
    }
  }
  type Leaving = {
    points: Point[];
    piece: Trunk | null;
    at: Point;
    way: Point;
    parent: Trunk;
    along: Point;
    t: number;
    atEnd: boolean;
  };
  const leaving: Leaving[] = [];
  const patches: Trunk[] = [];
  const runs = [
    ...pieces.map((piece) => ({ points: piece.points, piece })),
    ...ownList.map((points) => ({ points, piece: null })),
  ];
  for (const { points, piece } of runs) {
    if (points.length < 2) continue;
    const at = points[0] as Point;
    const way = unitTo(at, points[1] as Point);
    const first = gap(at, points[1] as Point);
    let found: Leaving | null = null;
    for (const parent of pieces) {
      if (parent === piece) continue;
      const pp = parent.points;
      for (let i = 1; i < pp.length && !found; i++) {
        const a = pp[i - 1] as Point;
        const b = pp[i] as Point;
        if (samePoint(at, a) || distanceToSegment(at, a, b) >= NEAR) continue;
        const along = unitTo(a, b);
        const atEnd = samePoint(at, b);
        const turnsOn = atEnd && i < pp.length - 1;
        if (Math.abs(dot(along, way)) < 0.01) {
          // Where the parent turns the run's way, the run lies along it.
          if (turnsOn && dot(unitTo(b, pp[i + 1] as Point), way) > 0.99) continue;
          // A run leaving just past the parent's corner starts its arc past
          // that corner's rounding, so its patch begins on the drawn parent.
          const before = pp[i - 2];
          const corner = before ? Math.min(radius, gap(before, a) / 2, gap(a, b) / 2) : 0;
          const t = Math.min(radius, (gap(a, at) - corner) / 2, first / 3);
          if (t > NEAR) {
            found = { points, piece, at, way, parent, along, t, atEnd: atEnd && !turnsOn };
          }
        } else if (turnsOn && dot(along, way) > 0.99) {
          // Straight on where the parent turns: the straight piece its
          // rounded corner leaves out.
          const t = Math.min(radius, gap(a, b) / 2, gap(b, pp[i + 1] as Point) / 2);
          patches.push({
            points: [step(b, along, -t), b],
            ...(parent.width !== undefined && { width: parent.width }),
          });
        }
      }
      if (found) break;
    }
    if (found) leaving.push(found);
  }
  // Arcs near each other share the room: a run forking off the trunk's end
  // that others leave close to its start takes a third of the way to the
  // first of them, and those leaving it start their arcs past its arc — so
  // no straight piece of a patch runs back over a fork's corner.
  for (const run of leaving) {
    if (!run.piece) continue;
    for (const other of leaving) {
      if (other.parent === run.piece) run.t = Math.min(run.t, gap(run.at, other.at) / 3);
    }
  }
  // The two arcs of a fork are alike (the design's 6.3: a symmetric «<»).
  for (const run of leaving) {
    for (const other of leaving) {
      if (other !== run && samePoint(other.at, run.at) && dot(other.way, run.way) < -0.99) {
        run.t = Math.min(run.t, other.t);
      }
    }
  }
  for (const run of leaving) {
    const parent = leaving.find((other) => other.piece === run.parent);
    if (parent) run.t = Math.min(run.t, (gap(parent.at, run.at) - parent.t) / 2);
  }
  const trims = new Map<Trunk, number>();
  for (const run of leaving) {
    const { at, way, along, t } = run;
    const width = run.piece?.width ?? run.parent.width;
    patches.push({
      points: [step(at, along, -2 * t), at, step(at, way, 2 * t)],
      ...(width !== undefined && { width }),
    });
    // Every leaving run starts past its arc — runs leaving one spot both
    // ways too: nothing passes the junction, the two arcs fork from the
    // trunk (the design's 6.3), no «)» of a spine running on between them.
    run.points[0] = step(at, way, 2 * t);
    if (run.atEnd) {
      const straightOn = runs.some(
        (other) =>
          other.points !== run.points &&
          other.points.length > 1 &&
          samePoint(other.points[0] as Point, at) &&
          dot(unitTo(other.points[0] as Point, other.points[1] as Point), along) > 0.99,
      );
      if (!straightOn) trims.set(run.parent, Math.min(trims.get(run.parent) ?? t, t));
    }
  }
  for (const [parent, t] of trims) {
    const end = parent.points.at(-1) as Point;
    const into = unitTo(parent.points.at(-2) as Point, end);
    parent.points[parent.points.length - 1] = step(end, into, -t);
  }
  return { trunks: [...pieces, ...patches], owns: ownList };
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
    // Its words in the middle of its last run, into its block (the room
    // `labelRoom` left there), on the line — or where they were dragged on
    // its own part (`bundleLabel`) —: never on the shared trunk.
    return {
      ...line,
      ...route,
      style,
      labelT: line.bundleLabel?.t ?? lastRunMiddle(route, bundle, line),
      labelOffset: line.bundleLabel?.offset ?? 0,
    };
  }
  // A metro's lane is all its own: labelled as the free line, unless dragged
  // while in it.
  return {
    ...line,
    ...route,
    style,
    ...(line.bundleLabel && {
      labelT: line.bundleLabel.t,
      labelOffset: line.bundleLabel.offset,
    }),
  };
}

// Where a bundled link's label sits when not dragged (`labelT` on its drawn
// part): a bus's the middle of its last run, a metro's where the free line
// has it (else the middle); null when the bundle does not route it (not a
// member, or on its own route): its label is then a free line's.
export function bundledLabelHome(line: Line, result: BundleResult): number | null {
  const route = result.lines.get(line.id);
  const bundle = route && result.bundles.get(result.owners.get(line.id) ?? "");
  if (!route || !bundle) return null;
  return bundle.bus ? lastRunMiddle(route, bundle, line) : (line.labelT ?? 0.5);
}

// Where the middle of a bus link's last run (into its block) lies along its
// drawn part, as a fraction of its length (a line label's `labelT`).
function lastRunMiddle(route: BundledLine, bundle: Bundle, line: Line): number {
  const path = [{ x: route.x1, y: route.y1 }, ...route.points, { x: route.x2, y: route.y2 }];
  const lengths = path.slice(1).map((b, i) => gap(path[i] as Point, b));
  const total = lengths.reduce((sum, l) => sum + l, 0);
  if (total === 0) return 0.5;
  // The drawn part runs the line's way: its block is at its end unless the
  // line starts there.
  const intoEnd = line.startBinding?.nodeId === bundle.block;
  const last = intoEnd ? (lengths.at(-1) as number) : (lengths[0] as number);
  const middle = intoEnd ? total - last / 2 : last / 2;
  return middle / total;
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
