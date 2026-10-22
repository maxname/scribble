// Drawing a mind map (mindmap.ts) into a node's decor: branches first —
// tapering from the centre, right-angled or braced by structure — then the
// nodes by level (the dark centre, pills, words on a line), their marks, and
// what is picked.
import { type Container, type FillGradient, Graphics, Text, TextStyle } from "pixi.js";
import { type DiagramInk, PRINT_INK } from "./desk-diagrams";
import type { Point } from "./geometry";
import { MIND_SUBTITLE, MIND_TEXT, mindMarksX, mindTextPlace } from "./label-layout";
import {
  type LaidMindNode,
  MIND_COLOR_INFO,
  MIND_PLUS_RADIUS,
  type MindEdge,
  type MindmapLayout,
  mindPlusButtons,
  mindSubtitle,
} from "./mindmap";
import { roundedPolyline } from "./outline";
import { FONT_STACKS, resolveColor } from "./style";

const VIOLET = 0x6d28d9;
const color = (hex: string) => resolveColor(hex, false);
const flat = (points: readonly Point[]) => points.flatMap((p) => [p.x, p.y]);

type Gradient = (direction: "south", from: number, to: number) => FillGradient;

export interface MindDecor {
  selection: string | null;
  editing: string | null;
  // Links to sheets: «Лист 3» by node.
  links: Readonly<Record<string, string>>;
  // The «+» round the picked node (a child, a sibling): only where it can be
  // edited.
  plus?: boolean;
}

export function drawMindmap(
  decor: Container,
  layout: MindmapLayout,
  resolution: number,
  extras: MindDecor,
  gradient: Gradient,
  // Lying on the dark desk outside a sheet: branches and the words on a
  // line are lifted to read there (desk-diagrams.ts).
  ink: DiagramInk = PRINT_INK,
): void {
  const branches = new Graphics();
  const shapes = new Graphics();
  const marks = new Graphics();
  decor.addChild(branches, shapes);
  const words: Text[] = [];
  for (const edge of layout.edges) {
    drawEdge(branches, edge, layout.roundedBranches !== false, ink);
  }
  const label = (value: string, size: number, weight: string, fill: number) => {
    const t = new Text({
      text: value,
      style: new TextStyle({
        fontFamily: FONT_STACKS.sans,
        fontSize: size,
        fontWeight: weight as "400",
        fill,
      }),
    });
    t.resolution = resolution;
    words.push(t);
    return t;
  };
  for (const laid of layout.nodes) {
    const { box, level, node } = laid;
    const tone = MIND_COLOR_INFO[laid.color];
    const editing = extras.editing === node.id;
    if (level === "center") {
      shapes
        .roundRect(box.x, box.y + 3, box.width, box.height, 20)
        .fill({ color: 0x28211d, alpha: 0.12 });
      shapes
        .roundRect(box.x, box.y, box.width, box.height, 20)
        .fill(gradient("south", 0x463d38, 0x28211d))
        .stroke({ width: 1.5, color: 0x28211d });
    } else if (level === "pill" && editing) {
      // Its words typed in place: the pill turns white paper ringed in
      // violet, the field over it bare (the design's 2.8).
      shapes
        .roundRect(box.x, box.y, box.width, box.height, box.height / 2)
        .fill(0xffffff)
        .stroke({ width: 2, color: VIOLET });
    } else if (level === "pill") {
      shapes
        .roundRect(box.x, box.y + 3, box.width, box.height, box.height / 2)
        .fill({ color: color(tone.line), alpha: 0.18 });
      shapes
        .roundRect(box.x, box.y, box.width, box.height, box.height / 2)
        .fill(gradient("south", color(tone.light), color(tone.fill)))
        .stroke({ width: 1.5, color: color(tone.line) });
    }
    const font = MIND_TEXT[level];
    // Words on a line lie on the desk; a pill's and the centre's on their own.
    const onLine = level === "line" || level === "small";
    const fill = onLine ? ink.words(color(font.color)) : color(font.color);
    const text = label(node.text || " ", font.size, font.weight, fill);
    // The words and the marks after them, centred in a pill or the centre,
    // from the left on a line (label-layout.ts: the field typing them goes
    // there too).
    const marksWidth = mindMarksWidth(laid, extras.links);
    const place = mindTextPlace(laid, text.width, text.height, marksWidth);
    const marksX = mindMarksX(place, text.width);
    if (level === "line" || level === "small") {
      const content = marksWidth > 0 ? marksX + marksWidth - place.x : text.width;
      // The branch runs on as the words' underline.
      shapes
        .moveTo(box.x, box.y + box.height)
        .lineTo(box.x + Math.max(box.width, content + 10), box.y + box.height)
        .stroke({
          width: level === "small" ? 1.3 : 2,
          color: ink.line(color(tone.line)),
          cap: "round",
        });
    }
    text.position.set(place.x, place.y);
    text.visible = !editing;
    const subtitle = mindSubtitle(node, laid.depth);
    if (subtitle) {
      // The centre's second line, under its words (stays while they are typed).
      const sub = label(
        subtitle,
        MIND_SUBTITLE.size,
        MIND_SUBTITLE.weight,
        color(MIND_SUBTITLE.color),
      );
      sub.position.set(
        box.x + box.width / 2 - sub.width / 2,
        place.y + text.height + MIND_SUBTITLE.gap,
      );
    }
    if (marksWidth > 0 && !(editing && level === "pill")) {
      markRow({ g: marks, label, ink }, laid, marksX, place.y + text.height / 2, extras.links);
    }
    if (laid.ownLayout) {
      // Its own structure: a small branching glyph at the corner.
      const gx = box.x + box.width - 4;
      const gy = box.y - 4;
      marks
        .circle(gx, gy, 6)
        .fill(0xffffff)
        .stroke({ width: 1, color: color(tone.line) });
      marks
        .moveTo(gx - 3, gy)
        .lineTo(gx + 3, gy - 2.5)
        .moveTo(gx - 3, gy)
        .lineTo(gx + 3, gy + 2.5)
        .stroke({ width: 1.1, color: color(tone.line), cap: "round" });
    }
    if (extras.selection === node.id) {
      // A white gap, then the violet ring (2 px each), as round as the node.
      const ring = (inset: number, tone: number) =>
        shapes
          .roundRect(
            box.x - inset,
            box.y - inset,
            box.width + inset * 2,
            box.height + inset * 2,
            level === "pill" ? box.height / 2 + inset : level === "center" ? 20 + inset : 4 + inset,
          )
          .stroke({ width: 2, color: tone });
      if (!(editing && level === "pill")) {
        ring(1.75, 0xffffff);
        ring(3.75, VIOLET);
      }
      if (extras.plus) plusButtons(marks, laid);
    }
  }
  decor.addChild(marks, ...words);
}

// The picked node's «+» (mindmap.ts `mindPlusButtons`): a filled violet
// one for a child, an outlined one for a sibling.
function plusButtons(g: Graphics, laid: LaidMindNode): void {
  for (const { kind, at } of mindPlusButtons(laid)) {
    const r = MIND_PLUS_RADIUS;
    if (kind === "child") {
      g.circle(at.x, at.y + 2, r).fill({ color: VIOLET, alpha: 0.18 });
      g.circle(at.x, at.y, r).fill(VIOLET);
    } else {
      g.circle(at.x, at.y, r - 0.75)
        .fill(0xffffff)
        .stroke({ width: 1.5, color: VIOLET });
    }
    const tone = kind === "child" ? 0xffffff : VIOLET;
    g.moveTo(at.x - 4.5, at.y)
      .lineTo(at.x + 4.5, at.y)
      .moveTo(at.x, at.y - 4.5)
      .lineTo(at.x, at.y + 4.5)
      .stroke({ width: 1.8, color: tone, cap: "round" });
  }
}

type Label = (value: string, size: number, weight: string, fill: number) => Text;

// The room a node's marks take after its words (0: none), as the canvas
// places them (the field typing the words keeps clear of them too).
export function mindMarksWidth(laid: LaidMindNode, links: MindDecor["links"]): number {
  return markRow(null, laid, 0, 0, links);
}

// The marks after a node's words (done, priority, progress, note, link,
// folded count) drawn at (x, y-middle) — or only measured when `draw` is null.
function markRow(
  draw: { g: Graphics; label: Label; ink: DiagramInk } | null,
  laid: LaidMindNode,
  x: number,
  y: number,
  links: MindDecor["links"],
): number {
  const { node } = laid;
  let at = x;
  const gap = 5;
  const step = (width: number) => {
    at += width + gap;
  };
  if (node.done) {
    if (draw) {
      const { g } = draw;
      g.circle(at + 7, y, 7).fill(color("#2f8f5b"));
      g.moveTo(at + 3.8, y)
        .lineTo(at + 6.2, y + 2.4)
        .lineTo(at + 10.4, y - 2.4)
        .stroke({ width: 1.6, color: 0xffffff, cap: "round", join: "round" });
    }
    step(14);
  }
  if (node.priority) {
    if (draw) {
      // A round badge (the design's 2.7: «Kafka CDC ①»).
      const { g, label } = draw;
      g.circle(at + 7.5, y, 7.5).fill(
        color(node.priority === 1 ? "#dc2626" : node.priority === 2 ? "#e39a62" : "#a8a09b"),
      );
      const t = label(`${node.priority}`, 9, "700", 0xffffff);
      t.position.set(at + 7.5 - t.width / 2, y - t.height / 2);
    }
    step(15);
  }
  if (node.progress !== undefined) {
    if (draw) {
      const { g } = draw;
      const tone = color(MIND_COLOR_INFO[laid.color].line);
      g.circle(at + 7, y, 6.5)
        .fill(0xffffff)
        .stroke({ width: 1.3, color: tone });
      const share = node.progress / 100;
      if (share > 0) {
        const points: Point[] = [{ x: at + 7, y }];
        for (let i = 0; i <= 24; i++) {
          const angle = -Math.PI / 2 + (share * Math.PI * 2 * i) / 24;
          points.push({ x: at + 7 + Math.cos(angle) * 5, y: y + Math.sin(angle) * 5 });
        }
        g.poly(flat(points)).fill(tone);
      }
    }
    step(14);
  }
  if (node.note && !mindSubtitle(node, laid.depth)) {
    if (draw) {
      const { g } = draw;
      const tone = draw.ink.line(color("#8a817c"));
      g.roundRect(at, y - 6.5, 11, 13, 2).stroke({ width: 1.2, color: tone });
      g.moveTo(at + 2.5, y - 2.5)
        .lineTo(at + 8.5, y - 2.5)
        .moveTo(at + 2.5, y + 0.5)
        .lineTo(at + 8.5, y + 0.5)
        .moveTo(at + 2.5, y + 3.5)
        .lineTo(at + 6.5, y + 3.5)
        .stroke({ width: 1, color: tone });
    }
    step(11);
  }
  const link = links[node.id];
  if (node.link) {
    const words = `↗ ${link ?? "Лист удалён"}`;
    if (draw) {
      const { g, label } = draw;
      const t = label(words, 10.5, "600", color("#1e3a6e"));
      g.roundRect(at, y - 8.5, t.width + 10, 17, 5).fill(color("#e6eefb"));
      t.position.set(at + 5, y - t.height / 2);
      step(t.width + 10);
    } else step(words.length * 6.4 + 10);
  }
  if (laid.hidden > 0) {
    const words = `+${laid.hidden}`;
    if (draw) {
      const { g, label } = draw;
      const t = label(words, 10.5, "600", color("#57504b"));
      g.roundRect(at, y - 8.5, t.width + 10, 17, 8.5)
        .fill(color("#f2efed"))
        .stroke({ width: 1, color: color("#ddd8d5") });
      t.position.set(at + 5, y - t.height / 2);
      step(t.width + 10);
    } else step(words.length * 6.6 + 10);
  }
  return at > x ? at - x - gap : 0;
}

function bezier(a: Point, b: Point, steps = 16): Point[] {
  const mid = (a.x + b.x) / 2;
  const points: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    // Horizontal tangents at both ends.
    const x = u * u * u * a.x + 3 * u * u * t * mid + 3 * u * t * t * mid + t * t * t * b.x;
    const y = u * u * u * a.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t * t * t * b.y;
    points.push({ x, y });
  }
  return points;
}

function drawEdge(g: Graphics, edge: MindEdge, rounded: boolean, ink: DiagramInk): void {
  const tone = ink.line(color(MIND_COLOR_INFO[edge.color].line));
  switch (edge.kind) {
    case "taper": {
      const [wa, wb] = edge.widths;
      const top = bezier(
        { x: edge.from.x, y: edge.from.y - wa / 2 },
        { x: edge.to.x, y: edge.to.y - wb / 2 },
      );
      const bottom = bezier(
        { x: edge.from.x, y: edge.from.y + wa / 2 },
        { x: edge.to.x, y: edge.to.y + wb / 2 },
      ).reverse();
      g.poly(flat([...top, ...bottom])).fill(tone);
      break;
    }
    case "line":
      g.poly(flat(roundedPolyline(edge.points, rounded ? 8 : 0)), false).stroke({
        width: edge.width,
        color: tone,
        join: rounded ? "round" : "miter",
        cap: rounded ? "round" : "butt",
      });
      break;
    case "brace": {
      const { x, y1, y2, side } = edge;
      const s = side;
      const mid = (y1 + y2) / 2;
      const r = Math.min(8, (y2 - y1) / 4);
      g.moveTo(x + r * s, y1)
        .quadraticCurveTo(x, y1, x, y1 + r)
        .lineTo(x, mid - r)
        .quadraticCurveTo(x, mid, x - r * s, mid)
        .quadraticCurveTo(x, mid, x, mid + r)
        .lineTo(x, y2 - r)
        .quadraticCurveTo(x, y2, x + r * s, y2)
        .stroke({ width: 1.8, color: tone, cap: "round", join: "round" });
      break;
    }
    case "dot":
      g.circle(edge.at.x, edge.at.y, 5).fill(0xffffff);
      g.circle(edge.at.x, edge.at.y, 3.5).fill(tone);
      break;
  }
}
