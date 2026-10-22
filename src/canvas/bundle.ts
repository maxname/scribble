// Edge bundles (pure, the design's sheet 14): many links from one block (or
// into it) laid along a shared route instead of each its own way. Not a new
// thing on the page — a setting on the common end: the links, their labels
// and styles stay as they are, and dropping the setting gives them back. The
// targets are grouped by the frame they lie in (or by direction, 60° sectors
// from the source); the trunk leaves the source towards them, forks once and
// a branch runs to each group, where every link turns off to its own block.
// In a «tree» the shared part is one line as thick as the links it carries
// (the links themselves start where they leave it); in «metro» every link
// keeps its own lane, 5px apart, in an order where none crosses another.
import type { StyledNode } from "./doc";
import { ancestors, type FrameTree } from "./frames";
import { type Box, nodeBounds, type Point } from "./geometry";

export const BUNDLE_MODES = ["tree", "metro"] as const;
export type BundleMode = (typeof BUNDLE_MODES)[number];
export const BUNDLE_GROUPS = ["contour", "direction"] as const;
export type BundleGroupBy = (typeof BUNDLE_GROUPS)[number];

export interface BundleSettings {
  mode: BundleMode;
  groupBy: BundleGroupBy;
}

export function parseBundle(value: unknown): BundleSettings | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  return {
    mode: (BUNDLE_MODES as readonly unknown[]).includes(raw.mode)
      ? (raw.mode as BundleMode)
      : "metro",
    groupBy: (BUNDLE_GROUPS as readonly unknown[]).includes(raw.groupBy)
      ? (raw.groupBy as BundleGroupBy)
      : "contour",
  };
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
}

export interface BundleResult {
  lines: Map<string, BundledLine>;
  // By source block: its tree's trunk and branches.
  trunks: Map<string, Trunk[]>;
  // Lines drawn with a white casing (metro).
  casing: Set<string>;
  // By source block: how many links its bundle holds.
  sizes: Map<string, number>;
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
    trunks: new Map(),
    casing: new Set(),
    sizes: new Map(),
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
    const links = nodes.flatMap((line) => {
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
    const centres = links.map(({ target }) => {
      const b = nodeBounds(target);
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    });
    const dx = centres.reduce((sum, c) => sum + c.x - sc.x, 0);
    const dy = centres.reduce((sum, c) => sum + c.y - sc.y, 0);
    const axis =
      Math.abs(dx) >= Math.abs(dy)
        ? AXES[dx >= 0 ? "right" : "left"]
        : AXES[dy >= 0 ? "down" : "up"];
    const su = boxToUV(s, axis);
    const exit = { u: su.u1, v: (su.v0 + su.v1) / 2 };
    // Groups: the outermost frame of each target, or a 60° sector.
    const groups = new Map<string, { key: string; members: typeof items }>();
    const items = links.map((link, i) => {
      const box = boxToUV(nodeBounds(link.target), axis);
      return { ...link, box, vc: (box.v0 + box.v1) / 2, centre: centres[i] as Point };
    });
    for (const item of items) {
      let key: string;
      if (settings.groupBy === "contour") {
        key = ancestors(tree, item.target.id).at(-1) ?? `own:${item.target.id}`;
        if (key === ancestors(tree, source.id).at(-1)) key = `own:${item.target.id}`;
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
        uSub: Math.min(...members.map((m) => m.box.u0)) - STUB,
      };
    });
    laid.sort((a, b) => a.v - b.v);
    const nearest = Math.min(...laid.map((g) => g.uSub));
    const fork = exit.u + Math.max(STUB, Math.min(64, (nearest - exit.u) / 2));
    const ordered = laid.flatMap((group) => group.members.map((member) => ({ member, group })));
    const n = ordered.length;
    const metro = settings.mode === "metro";
    const trunks: Trunk[] = [];
    if (!metro) {
      trunks.push({
        points: [exit, { u: fork, v: exit.v }].map((p) => axis.fromUV({ x: p.u, y: p.v })),
        count: n,
      });
    }
    ordered.forEach(({ member, group }, k) => {
      const kg = group.members.indexOf(member);
      const m = group.members.length;
      const off = metro ? (k - (n - 1) / 2) * LANE : 0;
      const offIn = metro ? (kg - (m - 1) / 2) * LANE : 0;
      const straight = Math.abs(group.v - exit.v) < 1;
      const up = group.v < exit.v;
      const turn = fork + (straight ? 0 : up ? off : -off);
      const branchV = straight ? exit.v + off : group.v + offIn;
      const above = member.vc < branchV;
      const stubU = group.uSub + (metro ? (above ? offIn : -offIn) : 0);
      const end = { u: member.box.u0, v: member.vc };
      const full = [
        { u: exit.u, v: exit.v + off },
        { u: turn, v: exit.v + off },
        { u: turn, v: branchV },
        { u: stubU, v: branchV },
        { u: stubU, v: end.v },
        end,
      ];
      // A tree: the link starts where it leaves the branch.
      const own = metro ? full : full.slice(3);
      const points = simplify(own.map((p) => axis.fromUV({ x: p.u, y: p.v })));
      const path = member.reversed ? [...points].reverse() : points;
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
              { u: fork, v: exit.v },
              { u: fork, v: group.v },
              { u: group.uSub, v: group.v },
            ].map((p) => axis.fromUV({ x: p.u, y: p.v })),
          ),
          count: group.members.length,
        });
      }
      result.trunks.set(source.id, trunks);
    }
  }
  return result;
}

// A trunk's width for the links it carries.
export function trunkWidth(count: number): number {
  return Math.min(14, 1.5 + count * 0.9);
}
