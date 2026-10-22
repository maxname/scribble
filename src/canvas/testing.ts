// Fixtures for tests (not used by the app): random pages with what lines
// meet on them — blocks of every form, frames, ports, containers (zones
// with encryption, some laid out as rows, blocks in them), straight,
// right-angled and curved lines bound to sides, ports and nothing, hand
// order, bends and placed runs, data models (lines bound to the object),
// bundles — on the grid, so routes share tracks and cross exactly.
import type { Bundle, BundleResult } from "./bundle";
import type { StyledShape } from "./connectors";
import { parseContainer } from "./container";
import type { StyledNode } from "./doc";
import { addErTable, starterEr } from "./er-diagram";
import { distanceToSegment, GRID, type Point, SIDES, type Side } from "./geometry";
import { roundedPolyline } from "./outline";
import type { ShapeKind } from "./shapes";
import { DEFAULT_STYLE } from "./style";

const KINDS: ShapeKind[] = ["database", "server", "process", "decision", "user", "cloud"];

// `next` gives numbers in [0, 1) (seededRandom).
export function randomScene(
  next: () => number,
  { shapes = 40, lines = 60, span = 1600 } = {},
): StyledNode[] {
  const at = (range: number) => Math.round((next() * range) / GRID) * GRID;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
  const blocks: StyledShape[] = [];
  for (let i = 0; i < shapes; i++) {
    const roll = next();
    const type =
      roll < 0.05
        ? "frame"
        : roll < 0.12
          ? "container"
          : roll < 0.18
            ? "datamodel"
            : pick(["rect", "ellipse", "triangle", "shape"]);
    const big = type === "frame" || type === "container" || type === "datamodel";
    let serial = 0;
    const newId = () => `s${i}:er:${++serial}`;
    blocks.push({
      id: `s${i}`,
      type,
      x: at(span),
      y: at(span),
      width: big ? 320 + at(480) : 64 + at(128),
      height: big ? 240 + at(320) : 48 + at(96),
      style: { ...DEFAULT_STYLE, radius: pick([0, 0, 8]), strokeWidth: pick([1, 2, 3]) },
      text: "",
      ...(type === "shape" && { kind: pick(KINDS) }),
      ...(type === "container" && {
        container: parseContainer({
          zone: "dmz",
          encryption: { on: true },
          layout: pick(["free", "free", "rows"]),
        }),
      }),
      ...(type === "datamodel" && { er: addErTable(starterEr(newId), newId)?.settings }),
      ...(next() < 0.15 && {
        ports: [
          { id: "p1", side: pick(SIDES), t: 0.25 },
          { id: "p2", side: pick(SIDES), t: 0.75 },
        ],
      }),
    } as StyledShape);
  }
  // Blocks whose centre lies in a container are in it (the first one); a
  // container only in an earlier, bigger one (no cycles).
  blocks.forEach((block, index) => {
    if (block.type === "frame") return;
    const cx = block.x + block.width / 2;
    const cy = block.y + block.height / 2;
    const holder = blocks.find(
      (other, at) =>
        other.type === "container" &&
        other !== block &&
        (block.type !== "container" ||
          (at < index && other.width * other.height > block.width * block.height)) &&
        cx > other.x &&
        cx < other.x + other.width &&
        cy > other.y &&
        cy < other.y + other.height,
    );
    if (holder) block.parent = holder.id;
  });
  const ends = () => {
    if (next() < 0.1) return null;
    const shape = pick(blocks);
    const port = shape.ports && next() < 0.5 ? pick(shape.ports).id : undefined;
    return {
      nodeId: shape.id,
      side: next() < 0.6 ? null : (pick(SIDES) as Side),
      ...(next() < 0.1 && { order: Math.floor(next() * 3) }),
      ...(port && { port }),
    };
  };
  const out: StyledNode[] = [...blocks];
  for (let i = 0; i < lines; i++) {
    const orthogonal = next() < 0.7;
    const x1 = at(span);
    const y1 = at(span);
    const x2 = at(span);
    const y2 = at(span);
    const placed = orthogonal && next() < 0.1;
    const bent = !orthogonal && next() < 0.2;
    const line: StyledNode = {
      id: `l${i}`,
      type: "line",
      x1,
      y1,
      x2,
      y2,
      startBinding: ends(),
      endBinding: ends(),
      style: {
        ...DEFAULT_STYLE,
        // Some of the free ones curved (no extra draw: the scenes stay).
        routing: orthogonal ? "orthogonal" : x1 % (GRID * 3) === 0 ? "curved" : "straight",
        strokeWidth: pick([1, 2, 2, 3]),
        strokeStyle: pick(["solid", "solid", "dashed"]),
      },
      text: "",
      ...(placed && { channels: next() < 0.5 ? { x: next() } : { y: next() } }),
      ...(bent && { points: [{ x: at(span), y: at(span) }] }),
    };
    // Lines among the blocks in z-order, not only on top.
    out.splice(Math.floor(next() * (out.length + 1)), 0, line);
  }
  // Bundles (bundle.ts): settings on some blocks, most of their links in
  // them — and a few lines naming a block that is not at their end.
  const gathering = new Set(
    blocks
      .filter(
        (block) =>
          block.type !== "frame" &&
          block.type !== "container" &&
          block.type !== "datamodel" &&
          next() < 0.3,
      )
      .map((block) => {
        block.bundle = {
          mode: pick(["bus", "metro"] as const),
          groupBy: pick(["contour", "direction"] as const),
          elbow: pick(["sharp", "rounded"] as const),
          radius: pick([0, 10, 24]),
          weighted: next() < 0.3,
        };
        return block.id;
      }),
  );
  return out.map((node) => {
    if (node.type !== "line" || gathering.size === 0 || next() < 0.3) return node;
    const ends = [node.startBinding?.nodeId, node.endBinding?.nodeId];
    const block =
      ends.find((id) => id && gathering.has(id)) ??
      (next() < 0.1 ? pick([...gathering]) : undefined);
    return block ? { ...node, bundle: block } : node;
  });
}

// Where a bus's drawn runs meet square: an end of one run (a trunk piece
// rounded as the view draws it, or a link's own part as drawn) lying on
// another run's segment at right angles to its own end segment — a T or an
// L. A bus with rounded elbows has none: every run leaving the shared part
// curves off it (bundle.ts roundJunctions).
export function squareJoins(bundle: Bundle, result: BundleResult): Point[] {
  const bus = bundle.bus;
  if (!bus) return [];
  const runs = [
    ...bus.trunks.map((trunk) => roundedPolyline(trunk.points, bus.radius)),
    ...bundle.members.flatMap((id) => {
      const line = result.lines.get(id);
      if (!line) return [];
      const points = [{ x: line.x1, y: line.y1 }, ...line.points, { x: line.x2, y: line.y2 }];
      return [roundedPolyline(points, bus.radius)];
    }),
  ];
  const way = (a: Point, b: Point) => {
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
  };
  const found: Point[] = [];
  runs.forEach((run, k) => {
    if (run.length < 2) return;
    const ends = [
      { at: run[0] as Point, dir: way(run[0] as Point, run[1] as Point) },
      { at: run.at(-1) as Point, dir: way(run.at(-2) as Point, run.at(-1) as Point) },
    ];
    for (const { at, dir } of ends) {
      const square = runs.some(
        (other, j) =>
          j !== k &&
          other.some((b, i) => {
            if (i === 0) return false;
            const a = other[i - 1] as Point;
            if (distanceToSegment(at, a, b) > 0.5) return false;
            const d = way(a, b);
            return Math.abs(d.x * dir.x + d.y * dir.y) < 0.2;
          }),
      );
      if (square) found.push(at);
    }
  });
  return found;
}

// Where a bus forks both ways off one spot (two arcs from one corner turning
// opposite ways — the trunk into the middle of a group's spine) and some
// drawn run still passes through that corner: the spine running on between
// the arcs, read as a «)». The design's 6.3 has none: the arcs fork off the
// trunk's end and the spine is cut there. Returns those corners, and how many
// forks there were (so a test can tell it saw one).
export function forksThroughSpine(bundle: Bundle): { forks: number; through: Point[] } {
  const bus = bundle.bus;
  if (!bus) return { forks: 0, through: [] };
  const arcs = bus.trunks.filter((trunk) => trunk.points.length === 3).map((t) => t.points);
  const runs = bus.trunks.map((trunk) => roundedPolyline(trunk.points, bus.radius));
  const near = (a: Point, b: Point) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;
  const out = (arc: readonly Point[]) => {
    const [, c, e] = arc as [Point, Point, Point];
    const l = Math.hypot(e.x - c.x, e.y - c.y) || 1;
    return { x: (e.x - c.x) / l, y: (e.y - c.y) / l };
  };
  const corners: Point[] = [];
  arcs.forEach((a, i) => {
    for (const b of arcs.slice(i + 1)) {
      if (!near(a[1] as Point, b[1] as Point)) continue;
      const [da, db] = [out(a), out(b)];
      if (da.x * db.x + da.y * db.y < -0.99) corners.push(a[1] as Point);
    }
  });
  const through = corners.filter((corner) =>
    runs.some((run) =>
      run.some((q, i) => i > 0 && distanceToSegment(corner, run[i - 1] as Point, q) < 1),
    ),
  );
  return { forks: corners.length, through };
}
