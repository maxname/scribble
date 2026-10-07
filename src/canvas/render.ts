import { BlurFilter, Container, FillGradient, Graphics } from "pixi.js";
import type { StyledNode } from "./doc";
import { nodeBounds, type Point } from "./geometry";
import {
  arrowHead,
  dashPattern,
  dashSegments,
  dotGrid,
  dotSpacing,
  dotsAlong,
  type HeadShape,
  hatchLines,
  insetSegment,
  nodeOutline,
  type Outline,
  PATTERN_SPACING,
} from "./outline";
import { type GradientDirection, type NodeStyle, resolveColor, resolveGradientEnd } from "./style";

// A subtle "lifted" look suitable for diagrams, not a dramatic drop shadow.
const SHADOW_OFFSET = 1.5; // world px
const SHADOW_BLUR = 2;
const SHADOW_COLOR = 0x000000;
const PATTERN_WIDTH = 1;

// Gradient start → end in the shape's local 0..1 box; the end gets the gradient color.
const GRADIENT_AXIS: Record<GradientDirection, [Point, Point]> = {
  south: [
    { x: 0, y: 0 },
    { x: 0, y: 1 },
  ],
  north: [
    { x: 0, y: 1 },
    { x: 0, y: 0 },
  ],
  east: [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
  ],
  west: [
    { x: 1, y: 0 },
    { x: 0, y: 0 },
  ],
};

const flat = (points: readonly Point[]) => points.flatMap((p) => [p.x, p.y]);

// Fills that hide what is behind them (and so cast a solid shadow).
const isOpaqueFill = (style: NodeStyle) =>
  style.fillStyle === "solid" || style.fillStyle === "gradient";

// One canvas node: shadow, fill (solid, gradient, or a pattern clipped by a
// mask) and stroke, each its own Graphics so they stack correctly.
export class NodeView {
  readonly root = new Container();
  private readonly shadow = new Graphics();
  private readonly fill = new Graphics();
  private readonly pattern = new Graphics();
  private readonly patternMask = new Graphics();
  private readonly stroke = new Graphics();
  private blur: BlurFilter | null = null;
  private gradient: FillGradient | null = null;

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
    this.gradient?.destroy();
    this.gradient = null;
    this.root.alpha = alpha;

    const outline = nodeOutline(node, style.radius);
    const isLine = node.type === "line";
    const patterned = !isLine && ["hatch", "crosshatch", "dots"].includes(style.fillStyle);
    if (isLine) {
      drawLine(this.stroke, outline, style, strokeColor);
    } else {
      if (style.fillStyle === "solid") {
        this.fill.poly(flat(outline.points)).fill(fillColor);
      } else if (style.fillStyle === "gradient") {
        const [start, end] = GRADIENT_AXIS[style.gradientDirection];
        this.gradient = new FillGradient({
          type: "linear",
          start,
          end,
          textureSpace: "local",
          colorStops: [
            { offset: 0, color: fillColor },
            { offset: 1, color: resolveGradientEnd(style, dark) },
          ],
        });
        this.fill.poly(flat(outline.points)).fill(this.gradient);
      } else if (patterned) {
        this.patternMask.poly(flat(outline.points)).fill(0xffffff);
        drawPattern(this.pattern, nodeBounds(node), style.fillStyle, fillColor);
      }
      strokeOutline(this.stroke, outline, style, strokeColor);
    }
    this.pattern.mask = patterned ? this.patternMask : null;
    this.patternMask.visible = patterned;

    this.shadow.visible = style.shadow;
    if (style.shadow) {
      // A silhouette of what is opaque: solid/gradient fill plus the stroke
      // (patterns are see-through, a solid shadow would show between the lines).
      if (!isLine && isOpaqueFill(style)) {
        this.shadow.poly(flat(outline.points)).fill(SHADOW_COLOR);
      }
      if (isLine) {
        drawLine(this.shadow, outline, { ...style, strokeStyle: "solid" }, SHADOW_COLOR);
      } else if (style.strokeStyle !== "none") {
        strokeOutline(this.shadow, outline, { ...style, strokeStyle: "solid" }, SHADOW_COLOR);
      }
      this.shadow.alpha = dark ? 0.5 : 0.2;
      if (!this.blur) {
        this.blur = new BlurFilter({ strength: SHADOW_BLUR, quality: 2 });
        // Pixi pads by 2× strength, which clips the tail of the blur.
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
    this.gradient?.destroy();
  }
}

function strokeOutline(g: Graphics, outline: Outline, style: NodeStyle, color: number): void {
  const width = style.strokeWidth;
  if (style.strokeStyle === "none") {
    return;
  }
  if (style.strokeStyle === "dotted") {
    for (const dot of dotsAlong(outline, dotSpacing(width))) {
      g.circle(dot.x, dot.y, Math.max(width / 2, 0.75));
    }
    g.fill(color);
    return;
  }
  const pattern = dashPattern(style.strokeStyle, width);
  if (pattern) {
    for (const segment of dashSegments(outline, pattern)) {
      g.poly(flat(segment), false);
    }
  } else {
    g.poly(flat(outline.points), outline.closed);
  }
  g.stroke({ width, color, join: "round", cap: "round" });
}

function drawLine(g: Graphics, outline: Outline, style: NodeStyle, color: number): void {
  const [start, end] = outline.points as [Point, Point];
  // A line always has a visible stroke ("none" only applies to shapes).
  const lineStyle: NodeStyle =
    style.strokeStyle === "none" ? { ...style, strokeStyle: "solid" } : style;
  const startHead = arrowHead(style.startArrow, start, end, style.strokeWidth);
  const endHead = arrowHead(style.endArrow, end, start, style.strokeWidth);
  const segment = insetSegment(start, end, startHead.inset, endHead.inset);
  strokeOutline(g, { points: segment, closed: false }, lineStyle, color);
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
