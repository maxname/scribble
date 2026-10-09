// SVG path data to polylines (pure): enough of the syntax for the shape
// library's outlines (M L H V C S Q T A Z, absolute and relative). Curves and
// arcs are sampled into points.
import type { Point } from "./geometry";

export interface Subpath {
  points: Point[];
  closed: boolean;
}

const CURVE_STEPS = 12;
const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

function tokenize(d: string): (string | number)[] {
  const tokens: (string | number)[] = [];
  const re = /([MLHVCSQTAZmlhvcsqtaz])|(-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/g;
  for (let m = re.exec(d); m; m = re.exec(d)) {
    tokens.push(m[1] ?? Number(m[2]));
  }
  return tokens;
}

// The endpoint arc of SVG as points (after the spec's conversion to centre form).
function arcPoints(
  from: Point,
  rx: number,
  ry: number,
  rotation: number,
  large: boolean,
  sweep: boolean,
  to: Point,
): Point[] {
  if (rx === 0 || ry === 0 || (from.x === to.x && from.y === to.y)) return [to];
  const phi = (rotation * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (from.x - to.x) / 2;
  const dy = (from.y - to.y) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  let rxa = Math.abs(rx);
  let rya = Math.abs(ry);
  const lambda = (x1 * x1) / (rxa * rxa) + (y1 * y1) / (rya * rya);
  if (lambda > 1) {
    rxa *= Math.sqrt(lambda);
    rya *= Math.sqrt(lambda);
  }
  const num = rxa * rxa * rya * rya - rxa * rxa * y1 * y1 - rya * rya * x1 * x1;
  const den = rxa * rxa * y1 * y1 + rya * rya * x1 * x1;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cx1 = (k * rxa * y1) / rya;
  const cy1 = (-k * rya * x1) / rxa;
  const cx = cos * cx1 - sin * cy1 + (from.x + to.x) / 2;
  const cy = sin * cx1 + cos * cy1 + (from.y + to.y) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const start = angle(1, 0, (x1 - cx1) / rxa, (y1 - cy1) / rya);
  let delta = angle((x1 - cx1) / rxa, (y1 - cy1) / rya, (-x1 - cx1) / rxa, (-y1 - cy1) / rya);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  const steps = Math.max(4, Math.ceil((Math.abs(delta) / (Math.PI / 2)) * CURVE_STEPS));
  const points: Point[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = start + (delta * i) / steps;
    const ex = rxa * Math.cos(t);
    const ey = rya * Math.sin(t);
    points.push(i === steps ? to : { x: cos * ex - sin * ey + cx, y: sin * ex + cos * ey + cy });
  }
  return points;
}

function cubic(p0: Point, p1: Point, p2: Point, p3: Point): Point[] {
  const points: Point[] = [];
  for (let i = 1; i <= CURVE_STEPS; i++) {
    const t = i / CURVE_STEPS;
    const u = 1 - t;
    points.push({
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return points;
}

function quadratic(p0: Point, p1: Point, p2: Point): Point[] {
  const points: Point[] = [];
  for (let i = 1; i <= CURVE_STEPS; i++) {
    const t = i / CURVE_STEPS;
    const u = 1 - t;
    points.push({
      x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
      y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
    });
  }
  return points;
}

export function parsePath(d: string): Subpath[] {
  const tokens = tokenize(d);
  const result: Subpath[] = [];
  let current: Subpath | null = null;
  let at: Point = { x: 0, y: 0 };
  let start: Point = { x: 0, y: 0 };
  let lastControl: Point | null = null;
  let lastCommand = "";
  let i = 0;
  let command = "";
  const num = () => tokens[i++] as number;
  while (i < tokens.length) {
    const token = tokens[i];
    if (typeof token === "string") {
      command = token;
      i++;
    } else if (command === "M") {
      command = "L";
    } else if (command === "m") {
      command = "l";
    }
    const lower = command.toLowerCase();
    const rel = command !== command.toUpperCase();
    const ox = rel ? at.x : 0;
    const oy = rel ? at.y : 0;
    if (lower === "z") {
      if (current) current.closed = true;
      at = start;
      current = null;
      lastControl = null;
      lastCommand = "z";
      continue;
    }
    if (i + (ARGS[lower] ?? 0) > tokens.length) break;
    const push = (...points: Point[]) => {
      if (!current) {
        current = { points: [at], closed: false };
        result.push(current);
      }
      current.points.push(...points);
    };
    let control: Point | null = null;
    switch (lower) {
      case "m": {
        at = { x: ox + num(), y: oy + num() };
        start = at;
        current = { points: [at], closed: false };
        result.push(current);
        break;
      }
      case "l": {
        const to = { x: ox + num(), y: oy + num() };
        push(to);
        at = to;
        break;
      }
      case "h": {
        const to = { x: ox + num(), y: at.y };
        push(to);
        at = to;
        break;
      }
      case "v": {
        const to = { x: at.x, y: oy + num() };
        push(to);
        at = to;
        break;
      }
      case "c": {
        const c1 = { x: ox + num(), y: oy + num() };
        const c2 = { x: ox + num(), y: oy + num() };
        const to = { x: ox + num(), y: oy + num() };
        push(...cubic(at, c1, c2, to));
        control = c2;
        at = to;
        break;
      }
      case "s": {
        const c1: Point =
          lastControl && "cs".includes(lastCommand)
            ? { x: 2 * at.x - lastControl.x, y: 2 * at.y - lastControl.y }
            : at;
        const c2 = { x: ox + num(), y: oy + num() };
        const to = { x: ox + num(), y: oy + num() };
        push(...cubic(at, c1, c2, to));
        control = c2;
        at = to;
        break;
      }
      case "q": {
        const c = { x: ox + num(), y: oy + num() };
        const to = { x: ox + num(), y: oy + num() };
        push(...quadratic(at, c, to));
        control = c;
        at = to;
        break;
      }
      case "t": {
        const c: Point =
          lastControl && "qt".includes(lastCommand)
            ? { x: 2 * at.x - lastControl.x, y: 2 * at.y - lastControl.y }
            : at;
        const to = { x: ox + num(), y: oy + num() };
        push(...quadratic(at, c, to));
        control = c;
        at = to;
        break;
      }
      case "a": {
        const rx = num();
        const ry = num();
        const rotation = num();
        const large = num() !== 0;
        const sweep = num() !== 0;
        const to = { x: ox + num(), y: oy + num() };
        push(...arcPoints(at, rx, ry, rotation, large, sweep, to));
        at = to;
        break;
      }
      default:
        i++;
    }
    lastControl = control;
    lastCommand = lower;
  }
  return result.filter((sub) => sub.points.length > 1);
}

// Path data for an ellipse / circle / rounded rectangle (SVG elements the
// library draws with), so everything goes through `parsePath`.
export function ellipsePath(cx: number, cy: number, rx: number, ry = rx): string {
  return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
}

export function rectPath(x: number, y: number, w: number, h: number, r = 0): string {
  const k = Math.min(r, w / 2, h / 2);
  if (k <= 0) return `M${x} ${y}h${w}v${h}h${-w}Z`;
  return (
    `M${x + k} ${y}h${w - 2 * k}a${k} ${k} 0 0 1 ${k} ${k}v${h - 2 * k}a${k} ${k} 0 0 1 ${-k} ${k}` +
    `h${-(w - 2 * k)}a${k} ${k} 0 0 1 ${-k} ${-k}v${-(h - 2 * k)}a${k} ${k} 0 0 1 ${k} ${-k}Z`
  );
}
