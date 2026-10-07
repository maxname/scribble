import { BlurFilter, Container, Graphics } from "pixi.js";
import type { StyledNode } from "./doc";
import { nodeBounds, type Point } from "./geometry";
import {
  arrowHead,
  dashPattern,
  dashSegments,
  dotGrid,
  dotsAlong,
  type HeadShape,
  hatchLines,
  insetSegment,
  nodeOutline,
  type Outline,
  PATTERN_SPACING,
} from "./outline";
import { type NodeStyle, resolveColor } from "./style";

const SHADOW_OFFSET = 4; // world px
const SHADOW_BLUR = 6;
const SHADOW_COLOR = 0x000000;
const PATTERN_WIDTH = 1;

const flat = (points: readonly Point[]) => points.flatMap((p) => [p.x, p.y]);

// One canvas node: shadow, fill (solid, or a pattern clipped by a mask) and
// stroke, each its own Graphics so they stack correctly.
export class NodeView {
  readonly root = new Container();
  private readonly shadow = new Graphics();
  private readonly fill = new Graphics();
  private readonly pattern = new Graphics();
  private readonly patternMask = new Graphics();
  private readonly stroke = new Graphics();
  private blur: BlurFilter | null = null;

  constructor() {
    this.shadow.position.set(SHADOW_OFFSET, SHADOW_OFFSET);
    this.root.addChild(this.shadow, this.fill, this.pattern, this.patternMask, this.stroke);
  }

  draw(node: StyledNode, dark: boolean, alpha = 1): void {
    const { style } = node;
    const strokeColor = resolveColor(style.strokeColor, dark);
    const fillColor = resolveColor(style.fillColor, dark);
    for (const graphics of [this.shadow, this.fill, this.pattern, this.patternMask, this.stroke]) {
      graphics.clear();
    }
    this.root.alpha = alpha;

    const outline = nodeOutline(node, style.radius);
    const filled = node.type !== "line" && style.fillStyle !== "none";
    if (node.type === "line") {
      drawLine(this.stroke, outline, style, strokeColor);
    } else {
      if (style.fillStyle === "solid") {
        this.fill.poly(flat(outline.points)).fill(fillColor);
      } else if (filled) {
        this.patternMask.poly(flat(outline.points)).fill(0xffffff);
        drawPattern(this.pattern, nodeBounds(node), style.fillStyle, fillColor);
      }
      strokeOutline(this.stroke, outline, style, strokeColor);
    }
    this.pattern.mask = filled && style.fillStyle !== "solid" ? this.patternMask : null;
    this.patternMask.visible = this.pattern.mask !== null;

    this.shadow.visible = style.shadow;
    if (style.shadow) {
      // A soft silhouette of what is opaque: a solid fill plus the stroke
      // (patterns are see-through, a solid shadow would show between the lines).
      if (style.fillStyle === "solid" && node.type !== "line") {
        this.shadow.poly(flat(outline.points)).fill(SHADOW_COLOR);
      }
      const silhouette = { ...style, strokeStyle: "solid" as const };
      if (node.type === "line") {
        drawLine(this.shadow, outline, silhouette, SHADOW_COLOR);
      } else {
        strokeOutline(this.shadow, outline, silhouette, SHADOW_COLOR);
      }
      this.shadow.alpha = dark ? 0.6 : 0.25;
      if (!this.blur) {
        this.blur = new BlurFilter({ strength: SHADOW_BLUR, quality: 3 });
        // Pixi pads by 2× strength, which clips the tail of a quality-3 blur.
        this.blur.padding = SHADOW_BLUR * 4;
      }
      this.shadow.filters = [this.blur];
    } else {
      this.shadow.filters = [];
    }
  }

  destroy(): void {
    this.root.destroy({ children: true });
    this.blur?.destroy();
  }
}

function strokeOutline(g: Graphics, outline: Outline, style: NodeStyle, color: number): void {
  const width = style.strokeWidth;
  if (style.strokeStyle === "solid") {
    g.poly(flat(outline.points), outline.closed);
    g.stroke({ width, color, join: "round", cap: "round" });
    return;
  }
  const { dash, gap } = dashPattern(style.strokeStyle, width);
  if (style.strokeStyle === "dotted") {
    for (const dot of dotsAlong(outline, gap)) {
      g.circle(dot.x, dot.y, Math.max(width / 2, 0.75));
    }
    g.fill(color);
    return;
  }
  for (const segment of dashSegments(outline, dash, gap)) {
    g.poly(flat(segment), false);
  }
  g.stroke({ width, color, join: "round", cap: "round" });
}

function drawLine(g: Graphics, outline: Outline, style: NodeStyle, color: number): void {
  const [start, end] = outline.points as [Point, Point];
  const startHead = arrowHead(style.startArrow, start, end, style.strokeWidth);
  const endHead = arrowHead(style.endArrow, end, start, style.strokeWidth);
  const segment = insetSegment(start, end, startHead.inset, endHead.inset);
  strokeOutline(g, { points: segment, closed: false }, style, color);
  for (const head of [startHead.shape, endHead.shape]) {
    if (head) {
      drawHead(g, head, style.strokeWidth, color);
    }
  }
}

function drawHead(g: Graphics, head: HeadShape, width: number, color: number): void {
  const stroke = { width, color, join: "round", cap: "round" } as const;
  switch (head.kind) {
    case "open":
      g.poly(flat(head.points), false).stroke(stroke);
      return;
    case "filled":
      g.poly(flat(head.points)).fill(color).stroke(stroke);
      return;
    case "circle":
      g.circle(head.center.x, head.center.y, head.radius).fill(color).stroke(stroke);
      return;
  }
}

function drawPattern(
  g: Graphics,
  bounds: ReturnType<typeof nodeBounds>,
  fill: NodeStyle["fillStyle"],
  color: number,
): void {
  if (fill === "dots") {
    for (const dot of dotGrid(bounds)) {
      g.circle(dot.x, dot.y, PATTERN_SPACING / 6);
    }
    g.fill(color);
    return;
  }
  for (const [a, b] of hatchLines(bounds, fill === "crosshatch")) {
    g.moveTo(a.x, a.y).lineTo(b.x, b.y);
  }
  g.stroke({ width: PATTERN_WIDTH, color });
}
