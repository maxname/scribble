// Shared connector routes. Stored line geometry is never changed: dissolving a
// bundle restores every individual route, including manual bends and channels.
import type { StyledNode } from "./doc";
import { ancestors, type FrameTree } from "./frames";
import { type Box, linePath, nodeBounds, type Point } from "./geometry";

export const BUNDLE_MODES = ["tree", "metro"] as const;
export type BundleMode = (typeof BUNDLE_MODES)[number];
export const BUNDLE_GROUPS = ["contour", "direction"] as const;
export type BundleGroupBy = (typeof BUNDLE_GROUPS)[number];

export interface BundleSettings {
  mode: BundleMode;
  groupBy: BundleGroupBy;
  // Absent on legacy documents, where all incident links were bundled.
  edgeIds?: string[];
  autoCollect?: boolean;
  // Explicitly removed links stay out even while auto-collection is enabled.
  excludedEdgeIds?: string[];
  elbow?: "sharp" | "rounded";
  radius?: number;
  // World-space displacement of the shared trunk; endpoints stay attached.
  offset?: Point;
}

export function parseBundle(value: unknown): BundleSettings | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  const ids = (value: unknown) =>
    Array.isArray(value)
      ? [
          ...new Set(
            value.filter(
              (id): id is string => typeof id === "string" && id.length > 0 && id.length <= 100,
            ),
          ),
        ].slice(0, 10000)
      : undefined;
  const edgeIds = ids(raw.edgeIds);
  const excludedEdgeIds = ids(raw.excludedEdgeIds);
  const offset = raw.offset as Partial<Point> | null | undefined;
  const validOffset =
    offset &&
    typeof offset.x === "number" &&
    Number.isFinite(offset.x) &&
    typeof offset.y === "number" &&
    Number.isFinite(offset.y)
      ? {
          x: Math.max(-100000, Math.min(100000, offset.x)),
          y: Math.max(-100000, Math.min(100000, offset.y)),
        }
      : undefined;
  return {
    ...(validOffset && { offset: validOffset }),
    ...(edgeIds !== undefined && { edgeIds }),
    ...(excludedEdgeIds !== undefined && { excludedEdgeIds }),
    ...(typeof raw.autoCollect === "boolean" && { autoCollect: raw.autoCollect }),
    ...(raw.elbow === "sharp" || raw.elbow === "rounded" ? { elbow: raw.elbow } : {}),
    ...(typeof raw.radius === "number" &&
      Number.isFinite(raw.radius) && { radius: Math.max(0, Math.min(80, raw.radius)) }),
    mode: (BUNDLE_MODES as readonly unknown[]).includes(raw.mode)
      ? (raw.mode as BundleMode)
      : "metro",
    groupBy: (BUNDLE_GROUPS as readonly unknown[]).includes(raw.groupBy)
      ? (raw.groupBy as BundleGroupBy)
      : "contour",
  };
}

// New bundles are outgoing links from one source. Older settings retain their
// incoming links until explicitly edited, so existing documents do not change.
export function bundleEdges(
  nodes: readonly StyledNode[],
  sourceId: string,
  settings?: BundleSettings,
): (StyledNode & { type: "line" })[] {
  const alive = new Set(nodes.filter((node) => node.type !== "line").map((node) => node.id));
  return nodes.filter((node): node is StyledNode & { type: "line" } => {
    if (node.type !== "line") return false;
    const from = node.startBinding?.nodeId;
    const to = node.endBinding?.nodeId;
    const outgoing = from === sourceId && to !== sourceId && !!to && alive.has(to);
    if (settings?.edgeIds !== undefined) {
      return outgoing && settings.edgeIds.includes(node.id);
    }
    return (
      outgoing || (!!settings && to === sourceId && from !== sourceId && !!from && alive.has(from))
    );
  });
}

// A crossing means two interiors intersect, not that two connectors meet at
// their common source. This also detects crossings in hand-drawn polylines.
export function shouldSuggestBundle(nodes: readonly StyledNode[], source: StyledNode): boolean {
  if (source.type === "line" || source.bundle || source.bundleSuggestionDismissed) return false;
  const edges = bundleEdges(nodes, source.id);
  if (edges.length < 3) return false;
  const intersects = (a: Point, b: Point, c: Point, d: Point) => {
    const ux = b.x - a.x,
      uy = b.y - a.y,
      vx = d.x - c.x,
      vy = d.y - c.y;
    const determinant = ux * vy - uy * vx;
    if (Math.abs(determinant) < 1e-8) return false;
    const t = ((c.x - a.x) * vy - (c.y - a.y) * vx) / determinant;
    const u = ((c.x - a.x) * uy - (c.y - a.y) * ux) / determinant;
    return t > 0.001 && t < 0.999 && u > 0.001 && u < 0.999;
  };
  for (let i = 0; i < edges.length; i++) {
    const a = linePath(edges[i] as StyledNode & { type: "line" });
    for (let j = i + 1; j < edges.length; j++) {
      const b = linePath(edges[j] as StyledNode & { type: "line" });
      for (let ai = 1; ai < a.length; ai++)
        for (let bi = 1; bi < b.length; bi++) {
          if (intersects(a[ai - 1] as Point, a[ai] as Point, b[bi - 1] as Point, b[bi] as Point))
            return true;
        }
    }
  }
  return false;
}

export const LANE = 5;
const STUB = 24;

export interface BundledLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  points: Point[];
}

export interface Trunk {
  // The shared part in a tree, and how many links it carries.
  points: Point[];
  count: number;
  radius?: number;
}

export interface BundleResult {
  lines: Map<string, BundledLine>;
  // Full routes, including the shared part of a bus, for selection/hit tests.
  paths: Map<string, Point[]>;
  owners: Map<string, string>;
  radii: Map<string, number>;
  // By source block: its tree's trunk and branches.
  trunks: Map<string, Trunk[]>;
  // Lines drawn with a white casing (metro).
  casing: Set<string>;
  // By source block: how many links its bundle holds.
  sizes: Map<string, number>;
  // A handle on the first arm moves the whole source bundle.
  handles: Map<string, Point>;
}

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

// The routes of every bundle on the page (resolved nodes: lines with their
// ends where they are drawn).
export function bundleRoutes(nodes: readonly StyledNode[], tree: FrameTree): BundleResult {
  const result: BundleResult = {
    lines: new Map(),
    paths: new Map(),
    owners: new Map(),
    radii: new Map(),
    trunks: new Map(),
    casing: new Set(),
    sizes: new Map(),
    handles: new Map(),
  };
  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (const source of nodes) {
    if (source.type === "line" || !source.bundle) continue;
    const settings = source.bundle;
    // Its links: one end on it, the other on another block.
    // (An end on a block that is gone — deleted by someone meanwhile — is
    // no link.)
    const block = (id: string | undefined) => {
      const node = id === undefined || id === source.id ? undefined : byId.get(id);
      return node && node.type !== "line" ? node : undefined;
    };
    const links = bundleEdges(nodes, source.id, settings).flatMap((line) => {
      if (line.type !== "line") return [];
      const from = line.startBinding?.nodeId;
      const to = line.endBinding?.nodeId;
      const target = block(to);
      if (from === source.id && target) {
        return [{ line, target, reversed: false }];
      }
      const origin = block(from);
      if (to === source.id && origin) {
        return [{ line, target: origin, reversed: true }];
      }
      return [];
    });
    if (links.length < 2) continue;
    result.sizes.set(source.id, links.length);
    const s = nodeBounds(source);
    const sc = { x: s.x + s.width / 2, y: s.y + s.height / 2 };
    // Each side has its own outward arm. A single averaged direction makes
    // links behind the source turn back through the other metro lanes.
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
    for (const [direction, links] of arms) {
      const axis = AXES[direction];
      const centres = links.map(({ target }) => {
        const b = nodeBounds(target);
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      });
      const su = boxToUV(s, axis);
      const exit = { u: su.u1, v: (su.v0 + su.v1) / 2 };
      // Groups: the outermost frame of each target, or a 60° sector.
      const groups = new Map<string, { key: string; members: typeof items }>();
      const boxes = links.map((link) => boxToUV(nodeBounds(link.target), axis));
      const items = links.map((link, i) => {
        const box = boxes[i] as ReturnType<typeof boxToUV>;
        const centreV = (box.v0 + box.v1) / 2;
        // Collinear targets need separate attachment slots too, otherwise
        // the final runs merge and the farther line passes through the
        // nearer link's lane.
        const aligned = boxes
          .map((other, index) => ({ other, index }))
          .filter(({ other }) => Math.abs((other.v0 + other.v1) / 2 - centreV) < 1);
        const slot = aligned.findIndex(({ index }) => index === i);
        const offset = settings.mode === "metro" ? (slot - (aligned.length - 1) / 2) * LANE : 0;
        const vc =
          centreV +
          Math.max(-(box.v1 - box.v0) / 2 + 4, Math.min((box.v1 - box.v0) / 2 - 4, offset));
        return { ...link, box, vc, centre: centres[i] as Point };
      });
      for (const item of items) {
        let key: string;
        if (settings.groupBy === "contour") {
          const holders = ancestors(tree, item.target.id);
          const targetContainer = holders.find((id) => byId.get(id)?.type === "container");
          key = targetContainer ?? holders.at(-1) ?? `own:${item.target.id}`;
          if (
            key === ancestors(tree, source.id).find((id) => byId.get(id)?.type === "container") ||
            key === ancestors(tree, source.id).at(-1)
          )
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
        return {
          members,
          v: members.length === 1 ? median : (Math.min(...vs) + Math.max(...vs)) / 2,
          uSub:
            Math.min(
              ...members.map((m) => m.box.u0),
              ...(byId.get(group.key) && byId.get(group.key)?.type !== "line"
                ? [boxToUV(nodeBounds(byId.get(group.key) as StyledNode), axis).u0]
                : []),
            ) - STUB,
        };
      });
      laid.sort((a, b) => a.v - b.v);
      const nearest = Math.min(...laid.map((g) => g.uSub));
      const delta = axis.toUV(settings.offset ?? { x: 0, y: 0 });
      const fork = exit.u + Math.max(STUB, Math.min(64, (nearest - exit.u) / 2)) + delta.x;
      const spine = exit.v + delta.y;
      const lead = exit.u + Math.min(STUB, Math.abs(fork - exit.u) / 2);
      if (!result.handles.has(source.id))
        result.handles.set(source.id, axis.fromUV({ x: fork, y: spine }));
      const ordered = laid.flatMap((group) => group.members.map((member) => ({ member, group })));
      const n = ordered.length;
      const metro = settings.mode === "metro";
      const radius = settings.elbow === "rounded" ? (settings.radius ?? 10) : 0;
      const trunks: Trunk[] = [];
      if (!metro) {
        trunks.push({
          points: simplify(
            [exit, { u: lead, v: exit.v }, { u: lead, v: spine }, { u: fork, v: spine }].map((p) =>
              axis.fromUV({ x: p.u, y: p.v }),
            ),
          ),
          count: n,
          radius,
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
        // A shifted spine needs an orthogonal lead from the source. Parallel
        // lead turns retain the metro's lane ordering in either direction.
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
        // A tree: the link starts where it leaves the branch.
        const own = metro ? full : ownBranch;
        const points = simplify(own.map((p) => axis.fromUV({ x: p.u, y: p.v })));
        const path = member.reversed ? [...points].reverse() : points;
        const fullPath = simplify(full.map((p) => axis.fromUV({ x: p.u, y: p.v })));
        result.paths.set(member.line.id, member.reversed ? fullPath.reverse() : fullPath);
        result.owners.set(member.line.id, source.id);
        result.radii.set(member.line.id, radius);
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
            points: simplify(
              [
                { u: fork, v: spine },
                { u: fork, v: group.v },
                { u: group.uSub, v: group.v },
              ].map((p) => axis.fromUV({ x: p.u, y: p.v })),
            ),
            count: group.members.length,
            radius,
          });
        }
        result.trunks.set(source.id, [...(result.trunks.get(source.id) ?? []), ...trunks]);
      }
    }
  }
  return result;
}

// A bus is one uniform stroke, independent of the number of links.
export function trunkWidth(_count: number): number {
  return 2;
}

// A bus uses one width along its trunk and taps. Individual stored styles
// are retained, so dissolving it restores each link's original appearance.
export function bundleStrokeWidth(nodes: readonly StyledNode[], sourceId: string): number {
  const source = nodes.find((node) => node.id === sourceId);
  return (
    bundleEdges(nodes, sourceId, source?.type !== "line" ? source?.bundle : undefined)[0]?.style
      .strokeWidth ?? 2
  );
}
