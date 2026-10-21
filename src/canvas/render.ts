import { type BoundaryMark, containerCaption, parseContainer } from "./container";
import type { Participant } from "./sequence";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/400-italic.css";
import "@fontsource/ibm-plex-mono/600.css";
import "@fontsource/ibm-plex-mono/600-italic.css";
import "@fontsource/ibm-plex-serif/400.css";
import "@fontsource/ibm-plex-serif/400-italic.css";
import "@fontsource/ibm-plex-serif/600.css";
import "@fontsource/ibm-plex-serif/600-italic.css";
import "@fontsource-variable/ibm-plex-sans/standard-italic.css";
import {
  BlurFilter,
  CanvasPool,
  CanvasTextMetrics,
  Container,
  FillGradient,
  fontStringFromTextStyle,
  Graphics,
  Sprite,
  Text,
  TextStyle,
  type Texture,
} from "pixi.js";
import { plural } from "@/lib/plural";
import {
  type BadgeTone,
  CRITICAL_TONE,
  envTone,
  replicaLabel,
  stackDepth,
  VERSION_TONE,
} from "./block-meta";
import { portChipBox, portLabel, portTagDistance, portTagPlace } from "./block-ports";
import type { Trunk } from "./bundle";
import { CALLOUT_INFO, CALLOUT_PADDING, parseCallout } from "./callout";
import { sidePoint } from "./connectors";
import { curveOf } from "./curve";
import { diagramScale } from "./diagram";
import type { StyledNode } from "./doc";
import {
  parseTable,
  type Relation,
  relationMarks,
  TABLE_COLORS,
  TABLE_HEADER,
  TABLE_ROW,
  tableTone,
  visibleColumns,
} from "./er";
import { type ErPick, parseEr } from "./er-diagram";
import { type SheetCorner, sheetDecorBoxes } from "./frames";
import { type Box, linePath, nodeBounds, type Point, type ShapeNode } from "./geometry";
import { BADGE_FILL, badgeOutline, glyphBox, PLAIN_LOOK } from "./icon-look";
import { type Gap, JUMP_CLEAR, JUMP_GAP, JUMP_MIN_ALPHA } from "./jumps";
import { lineLabelPatch, TEXT_RENDERING } from "./label-layout";
import { LANE_COLORS, laneBoxes, parseLanes } from "./lanes";
import { LEGEND_SECTIONS, LEGEND_TITLE, type LegendRow } from "./legend";
import { LINE_KIND_INFO } from "./line-kinds";
import { layoutMindmap, parseMindmap } from "./mindmap";
import {
  arrowHead,
  cutPath,
  dashPattern,
  dashSegments,
  dotGrid,
  dotSpacing,
  dotsAlong,
  FRAME_RADIUS,
  fadeRuns,
  type HeadShape,
  hatchLines,
  insetPath,
  nodeOutline,
  type Outline,
  offsetPolyline,
  PATTERN_SPACING,
  roundedPolyline,
  TABLE_RADIUS,
  ZONE_RADIUS,
} from "./outline";
import { RefCache } from "./ref-cache";
import { drawEr } from "./render-er";
import { drawMindmap, type MindDecor } from "./render-mindmap";
import { drawSequence, type SequenceSelection } from "./render-sequence";
import {
  layoutRich,
  pieceSize,
  type RichLayout,
  type RichMarks,
  type RichParagraph,
  richFromPlain,
} from "./rich-text";
import { layoutSequence, parseSequence } from "./sequence";
import { mixRgb, shapeDrawing, shapeTones } from "./shapes";
import { jumpDirection } from "./sheet-links";
import { STAMP_STATUS_INFO, type StampStatus, type StampValues } from "./stamp";
import type { StepRow } from "./steps";
import {
  hasFooter,
  parseNote,
  STICKER_PADDING,
  STICKER_TONES,
  stickerFold,
  stickerOutline,
  WHITE_STICKER_BORDER,
} from "./sticker";
import {
  canvasBackground,
  colorAlpha,
  DEFAULT_STYLE,
  FONT_STACKS,
  type GradientDirection,
  luminance,
  type NodeStyle,
  resolveColor,
  resolveGradientEnd,
  resolveTextColor,
  type TextAlign,
  toCss,
  type VerticalAlign,
} from "./style";
import { parsePath } from "./svg-path";
import {
  blockOrigin,
  ellipsize,
  iconBoxes,
  labelBox,
  labelVerticalAlign,
  lineLabelBox,
  pointAlongPath,
  underlineSegments,
} from "./text";
import { parseZone, ZONE_INFO } from "./zone";

// Font faces a label may use. Canvas text does not trigger font loading, so
// the editor loads these explicitly and redraws once they are ready.
export const LABEL_FONTS = (["sans", "mono", "serif"] as const).flatMap((family) =>
  ["400", "600"].flatMap((weight) =>
    ["normal", "italic"].map((style) => `${style} ${weight} 16px ${FONT_STACKS[family]}`),
  ),
);

// --- label layout (the canvas and the field editing a label share it) ---

// Whether a label is drawn as formatted text: formatted, or plain with space
// between its paragraphs (stickers always: their task boxes). Lines never.
export function usesRichLabel(node: StyledNode): boolean {
  if (node.type === "line") return false;
  const spaced = node.style.paragraphSpacing > 0 && node.text.includes("\n");
  return Boolean(node.rich) || spaced || node.type === "sticker";
}

// Where a label is placed (world px): the box it wraps in and how it is
// aligned there. Lines: centred on the path (at `labelT`, `labelOffset`
// beside it); shapes: in their text box.
function labelPlace(node: StyledNode): { box: Box; align: TextAlign; vertical: VerticalAlign } {
  const { style } = node;
  if (node.type === "line") {
    return {
      box: lineLabelBox(linePath(node), node.labelT, node.labelOffset),
      align: "center",
      vertical: "middle",
    };
  }
  return {
    box: labelBox(node, node.icons?.length ?? 0, style.iconSize, style.iconCorner, style.iconFlow),
    align: style.textAlign,
    vertical: labelVerticalAlign(node, style.verticalAlign),
  };
}

// A plain label as the canvas lays it out (world px): the words' text style
// (`fill` their colour), top-left, size and line widths, in its place.
export interface PlainLabelLayout {
  box: Box;
  align: TextAlign;
  vertical: VerticalAlign;
  style: TextStyle;
  origin: Point;
  width: number;
  height: number;
  lineWidths: number[];
  // Each line's height (font size × the label's line height).
  lineHeight: number;
}

export function plainLabelLayout(node: StyledNode, fill = 0): PlainLabelLayout {
  const { style } = node;
  const { box, align, vertical } = labelPlace(node);
  const lineHeight = style.fontSize * style.lineHeight;
  const textStyle = new TextStyle({
    fontFamily: FONT_STACKS[style.fontFamily],
    fontSize: style.fontSize,
    fontWeight: style.bold ? "600" : "400",
    fontStyle: style.italic ? "italic" : "normal",
    fill,
    align,
    lineHeight,
    wordWrap: true,
    wordWrapWidth: box.width,
    breakWords: true,
  });
  const metrics = CanvasTextMetrics.measureText(node.text, textStyle);
  return {
    box,
    align,
    vertical,
    style: textStyle,
    origin: blockOrigin(box, metrics.width, metrics.height, align, vertical),
    width: metrics.width,
    height: metrics.height,
    lineWidths: metrics.lineWidths,
    lineHeight,
  };
}

// A formatted label as the canvas lays it out (world px): `layoutRich` in
// the label's box with the canvas' measures, placed there; the text styles
// of its pieces (`base` the label's colour) and where a piece's baseline
// sits in its own line box.
export interface RichLabelLayout {
  box: Box;
  align: TextAlign;
  vertical: VerticalAlign;
  layout: RichLayout;
  origin: Point;
  styleFor(marks: RichMarks, fill: number): TextStyle;
  ownBaseline(marks: RichMarks): number;
}

export function richLabelLayout(
  node: StyledNode,
  rich: readonly RichParagraph[],
  base = 0,
): RichLabelLayout {
  const { style } = node;
  const { box, align, vertical } = labelPlace(node);
  const styles = new Map<string, TextStyle>();
  const styleFor = (marks: RichMarks, fill: number) => {
    const size = pieceSize(marks, style.fontSize);
    const key = `${marks.code ? 1 : 0}${marks.b ? 1 : 0}${marks.i ? 1 : 0}${size}/${fill}`;
    let textStyle = styles.get(key);
    if (!textStyle) {
      textStyle = new TextStyle({
        fontFamily: FONT_STACKS[marks.code ? "mono" : style.fontFamily],
        fontSize: size,
        // Bold is semibold, in the editor too (index.css `.rich-editor b`).
        fontWeight: marks.b || style.bold ? "600" : "400",
        fontStyle: marks.i || style.italic ? "italic" : "normal",
        fill,
        lineHeight: size * style.lineHeight,
      });
      styles.set(key, textStyle);
    }
    return textStyle;
  };
  const metrics = (marks: RichMarks) => {
    const font = CanvasTextMetrics.measureFont(fontStringFromTextStyle(styleFor(marks, base)));
    return { ascent: font.ascent, descent: font.descent };
  };
  // Where a piece's baseline sits in its own line box (canvas text is
  // centred in it).
  const ownBaseline = (marks: RichMarks) => {
    const { ascent, descent } = metrics(marks);
    return (pieceSize(marks, style.fontSize) * style.lineHeight - (ascent + descent)) / 2 + ascent;
  };
  const layout = layoutRich(rich, {
    width: box.width,
    fontSize: style.fontSize,
    spacing: style.lineHeight,
    paragraphSpacing: style.paragraphSpacing,
    measure: (text, marks) => CanvasTextMetrics.measureText(text, styleFor(marks, base)).width,
    metrics,
  });
  return {
    box,
    align,
    vertical,
    layout,
    origin: blockOrigin(box, layout.width, layout.height, align, vertical),
    styleFor,
    ownBaseline,
  };
}

// A label's words as the canvas places them, plain or formatted (world px):
// the box they are placed in and how, their top-left and size.
// `style`: the words' own text style (formatted pieces change it).
export function labelLayout(node: StyledNode): {
  box: Box;
  align: TextAlign;
  vertical: VerticalAlign;
  origin: Point;
  width: number;
  height: number;
  style: TextStyle;
} {
  if (usesRichLabel(node)) {
    const laid = richLabelLayout(node, node.rich ?? richFromPlain(node.text));
    return {
      ...laid,
      width: laid.layout.width,
      height: laid.layout.height,
      style: laid.styleFor({}, 0),
    };
  }
  return plainLabelLayout(node);
}

let unhinted = false;

// Words are measured and drawn on the canvas unhinted, as the fields editing
// them lay them out: glyph advances keep their fractions. Hinted, Linux
// rounds them to whole px at the size the words are set in — the canvas'
// at the label's own size, a field's at its size on screen — so at any zoom
// but 100 % a label and its field had lines of other widths, wrapped
// elsewhere (macOS never hints: nothing changes there). Pixi has no setting
// for it: its measuring context and the pooled canvases it draws words on
// get it. Before any words are measured (Pixi keeps what it measured).
export function unhintCanvasText(): void {
  if (unhinted) return;
  unhinted = true;
  CanvasTextMetrics._context.textRendering = TEXT_RENDERING;
  CanvasTextMetrics.clearMetrics();
  const take = CanvasPool.getOptimalCanvasAndContext.bind(CanvasPool);
  CanvasPool.getOptimalCanvasAndContext = (...args) => {
    const taken = take(...args);
    taken.context.textRendering = TEXT_RENDERING;
    return taken;
  };
}

// The kind of field editing a label: a box of lines (a textarea, the
// formatted text's editable) or a one-line input (a mind map node's).
export type LabelField = "box" | "input";

const domBaselines = new Map<string, number>();

// Where the browser puts the baseline of words in `font` (CSS, at the size
// shown) in a field of `kind` whose lines are `lineHeight` px tall (an input
// as tall as one), from its top, laid out as the fields are. Measured — a
// zero-size box beside them sits on their baseline — as it depends on how
// the platform rounds the font's ascent and descent at that size (Linux
// moves a pixel from one to the other, more so unhinted), on the leading
// above the words being floored to whole px, and an input does not keep a
// line height below the font's own (it centres its words in that).
function domBaseline(font: string, lineHeight: number, kind: LabelField): number {
  const key = `${kind}/${font}/${lineHeight}`;
  let baseline = domBaselines.get(key);
  if (baseline === undefined) {
    const line = document.createElement("div");
    line.style.cssText =
      "position:absolute;left:0;top:0;visibility:hidden;pointer-events:none;white-space:pre";
    const field = kind === "input" ? document.createElement("input") : line;
    if (field instanceof HTMLInputElement) {
      field.value = "M";
      field.style.cssText = "margin:0;padding:0;border:0;vertical-align:baseline";
      field.style.height = `${lineHeight}px`;
      line.append(field);
    }
    field.style.font = font;
    field.style.lineHeight = `${lineHeight}px`;
    field.style.textRendering = TEXT_RENDERING;
    const mark = document.createElement("span");
    mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
    line.append(mark);
    document.body.append(line);
    baseline = mark.getBoundingClientRect().bottom - field.getBoundingClientRect().top;
    line.remove();
    // Kept once the fonts are in (until then the fallback font is measured).
    if (document.fonts.status === "loaded") {
      if (domBaselines.size > 500) domBaselines.clear();
      domBaselines.set(key, baseline);
    }
  }
  return baseline;
}

// How far below the browser's baseline the canvas puts it, for words in
// `style` shown at `zoom` (screen px) in a field of `kind` whose lines are as
// tall as theirs (the font's glyph height when they have no line height): a
// field over a label moves down by this to put its words on the label's
// baseline. The canvas centres the glyphs it measures (Pixi measureFont, at
// the label's own size) in the line box, scaled with the view; the browser
// places the baseline by the font's ascent and descent, rounded at the size
// shown (`domBaseline`).
export function baselineShift(style: TextStyle, zoom: number, kind: LabelField = "box"): number {
  const glyphs = CanvasTextMetrics.measureFont(fontStringFromTextStyle(style));
  const height = glyphs.ascent + glyphs.descent;
  const line = style.lineHeight || height;
  const canvas = Math.max(0, (line - height) / 2) + glyphs.ascent;
  const shown = style.clone();
  shown.fontSize = style.fontSize * zoom;
  return canvas * zoom - domBaseline(fontStringFromTextStyle(shown), line * zoom, kind);
}

// A frame as a sheet (frames.ts): the band of its print margins (`inset`,
// px) tinted while its bounds are shown (`tint`: an editing aid, never in a
// PNG), and its stamp and legend — what they show (the stamp's fields with
// the frame's and project's names and the sheet's number; the legend's rows
// gathered by the editor) and the corner they are pinned to. They are drawn
// over the frame's content (NodeView.overlay).
export interface SheetDraw {
  inset: number;
  tint: boolean;
  stamp: (StampValues & { line: boolean; corner: SheetCorner }) | null;
  legend: { rows: readonly LegendRow[]; brief: boolean; corner: SheetCorner } | null;
}

export interface DrawOptions {
  alpha?: number;
  // Child containers in a treemap: the parent's selected weight measure.
  containerWeight?: number;
  // Label texture resolution (see textResolution).
  textResolution?: number;
  // The label is being edited in an HTML overlay.
  hideLabel?: boolean;
  // Lines: where to break the stroke for lines crossing over it (`jumps.ts`).
  gaps?: readonly Gap[];
  // Shapes' icons: the library image for an asset id (null while loading),
  // filled with `color` (#rrggbb) when given.
  image?: (id: string, color?: string) => Texture | null;
  // Lines: the colour under the label (the canvas, or the frame it is in),
  // for the patch that keeps the line from striking through the text.
  surface?: number;
  // Stickers: «Ирина К. · вчера» for the footer, and the dashed tie to the
  // element it is attached to.
  byline?: string;
  tie?: { from: Point; to: Point } | null;
  // Frames: the sheet's print margins, its stamp and its legend.
  sheet?: SheetDraw;
  // Blocks with ports: the ones a line uses (drawn filled), and the one
  // selected.
  ports?: { used: readonly string[]; selected: string | null };
  // Lines on block ports: the number to show on the line by each such end
  // («:5432», block-ports.ts `portTag`).
  portTags?: { start?: string; end?: string };
  // Step lists: the frame's steps with their words.
  steps?: readonly StepRow[];
  // Callouts: the leader from the block (none for a footnote) and, for a
  // footnote, its letter.
  callout?: { leader: { dot: Point; path: Point[] } | null; letter: string | null };
  // Blocks with footnotes: their letters, on the top-right corner.
  footnotes?: readonly string[];
  // A link to another sheet: «Лист 3 · Дашборды», or the sheet is gone.
  sheetLink?: { label: string; broken: boolean };
  // Tables: the relations from their foreign keys, and the columns to
  // highlight (a selected relation's two ends).
  table?: { relations: readonly Relation[]; highlight: readonly string[] };
  // Sequence diagrams: participants' names from their blocks, and what is
  // picked in it.
  sequence?: {
    names: Readonly<Record<string, string>>;
    participants?: readonly Participant[];
    selection: SequenceSelection | null;
  };
  // Lines in a metro bundle: a white casing under them.
  casing?: boolean;
  // A bus's shared part (on its block's view; in a picture without the
  // block, on its first link's): in the links' colour and width, with the
  // head they have at the block drawn once.
  bundle?: { trunks: readonly Trunk[]; color: number; width: number; radius: number };
  // Mind maps: what is picked and edited, sheet links' labels.
  mindmap?: MindDecor;
  er?: ErPick | null;
  // Swimlanes: the lane picked on the canvas (a violet frame and its
  // height handle).
  lanes?: { selected: number | null };
  // Lines: locks where they cross a security zone's boundary.
  locks?: readonly BoundaryMark[];
}

// Shadows (world px): blocks and frames get a sheet's shadow like Tailwind's
// shadow-xs (0 1px 2px black at 5%; a little stronger here, as Pixi's blur
// spreads it thinner), lines a subtle "lifted" one.
interface ShadowLook {
  x: number;
  y: number;
  blur: number;
  alpha: { light: number; dark: number };
}
const SHADOWS: Record<"line" | "sheet", ShadowLook> = {
  line: { x: 1.5, y: 1.5, blur: 2, alpha: { light: 0.2, dark: 0.5 } },
  sheet: { x: 0, y: 1, blur: 1, alpha: { light: 0.1, dark: 0.4 } },
};
const SHADOW_COLOR = 0x000000;
// The ground under a library shape (the warm ink, at 7%).
const GROUND_SHADOW = 0x28211d;
// A legend's frame (the sheet's hairline), also round port chips.
const LEGEND_BORDER = 0xddd8d5;
// A full stamp's width (three columns).
const STAMP_WIDTH = 400;
// The band of a sheet's print margins while its bounds are shown: a warm
// tint of the paper, the same in both themes (the sheet keeps its print
// colours).
const SHEET_MARGIN_TINT = 0xfdf8f5;
// Replicas: how far each copy behind a block steps down and right.
const STACK_STEP = 6;
// A port's dot (about 7px across), and its colour when selected (the
// selection violet).
const PORT_RADIUS = 3.5;
const PORT_SELECTED = 0x6d28d9;
// Where a port is picked: a box this wide round its dot.
const PORT_HIT = 14;
// A sticker's far shadow (the design's drop-shadow 0 7px 9px at 15%).
const STICKER_SHADOW = { y: 7, blur: 4.5, alpha: 0.15 };

// A sticker's fold: lit at the corner, darker by its edge (cached per colour).
const folds = new Map<number, FillGradient>();
function foldGradient(fill: number): FillGradient {
  let gradient = folds.get(fill);
  if (!gradient) {
    gradient = new FillGradient({
      type: "linear",
      start: { x: 0, y: 0 },
      end: { x: 1, y: 1 },
      textureSpace: "local",
      colorStops: [
        { offset: 0, color: mixRgb(fill, 0xffffff, 0.55) },
        { offset: 0.32, color: mixRgb(fill, 0x000000, 0.04) },
        { offset: 0.5, color: mixRgb(fill, 0x000000, 0.16) },
        { offset: 1, color: mixRgb(fill, 0x000000, 0.16) },
      ],
    });
    folds.set(fill, gradient);
  }
  return gradient;
}
// Links in formatted labels, and the patch behind inline code (print colours).
const LINK_COLOR = 0x1d4ed8;
const CODE_BACKGROUND = 0xf2efed;
// The patch under a line's label (world px): rounded, with a hairline border.
const LABEL_PATCH_RADIUS = 4;
const LABEL_PATCH_BORDER = 0xe3dedc;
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

// Fill gradients, shared by every view drawing the same colours and
// direction and counted by them (ref-cache.ts): one no view draws any more
// is kept for reuse, past GRADIENT_SPARE such (a colour dragged through in
// the picker) the one unused longest is freed.
const GRADIENT_SPARE = 256;
const gradients = new RefCache<FillGradient>(GRADIENT_SPARE, freeGradient);

// Pixi keeps the batch bind groups of big graphics for good, each listening
// to its textures and warning when one is destroyed. Nothing draws this
// gradient any more, so none of them is used again: they are let go first.
function freeGradient(gradient: FillGradient): void {
  const source = gradient.texture?.source;
  source?.removeAllListeners("change");
  source?.style.removeAllListeners("change");
  gradient.destroy();
}

function makeGradient(direction: GradientDirection, from: number, to: number): FillGradient {
  const [start, end] = GRADIENT_AXIS[direction];
  return new FillGradient({
    type: "linear",
    start,
    end,
    textureSpace: "local",
    colorStops: [
      { offset: 0, color: from },
      { offset: 1, color: to },
    ],
  });
}

// Frees the gradients no view draws (an editor went away).
export function freeUnusedGradients(): void {
  gradients.trim();
}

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
  private readonly label = new Text({ text: "" });
  private readonly underline = new Graphics();
  private readonly labelBackground = new Graphics();
  // Formatted labels: highlights and code backgrounds, the text pieces, then
  // underlines and strikethroughs.
  private readonly richBackground = new Graphics();
  private readonly richText = new Container();
  private readonly richLines = new Graphics();
  private readonly icons = new Container();
  // Stickers: the tie to their element (under them), and the «Агент» label
  // and footer (over them).
  private readonly tieLine = new Graphics();
  private readonly decor = new Container();
  // Frames: the band of the print margins (under the content), and the
  // sheet's stamp and legend — drawn over the content: the editor puts
  // `overlay` after the frame's content (placeViews).
  private readonly sheetTint = new Graphics();
  readonly overlay = new Container();
  // Where the stamp and the legend are (world), for picking the frame by them.
  sheetBoxes: Box[] = [];
  private blur: BlurFilter | null = null;
  private shadowBlur = 0;
  // The shared gradients (their keys) its shape and its decor (sequence
  // diagrams, mind maps) are drawn with, given back when they are redrawn;
  // and those the drawing under way takes.
  private shapeGradients: string[] = [];
  private decorGradients: string[] = [];
  private taking: string[] = [];
  // What was drawn last: rendering runs on every pan/zoom frame, redrawing
  // (and re-rasterizing text) only when something visible changed.
  private shapeKey = "";
  // The line being drawn has a white casing (a metro bundle).
  private casing = false;
  // Where the label was drawn (world), for hit testing; null without one.
  labelRect: Box | null = null;
  // A line label's patch (world), for the selection drawn round it.
  labelPatch: Box | null = null;
  // Links in a formatted label (world boxes), for ⌘/Ctrl+click.
  links: { box: Box; href: string }[] = [];
  // Task boxes in a sticker (world), for ticking them with a click.
  tasks: { box: Box; paragraph: number }[] = [];
  // A step list's size for its rows (world), for the editor to fit its box to.
  legendSize: { width: number; height: number } | null = null;
  // Where the block's ports are (world), for picking one.
  portBoxes: { id: string; box: Box }[] = [];
  // Where its link to another sheet is drawn (world), for ⌘-click and hover.
  sheetLinkBox: Box | null = null;
  private labelKey = "";
  private iconKey = "";

  constructor() {
    this.root.addChild(
      this.tieLine,
      this.shadow,
      this.fill,
      this.pattern,
      this.patternMask,
      this.sheetTint,
      this.stroke,
      this.labelBackground,
      this.underline,
      this.label,
      this.richBackground,
      this.richText,
      this.richLines,
      this.icons,
      this.decor,
    );
  }

  // A shared fill gradient, taken by the drawing under way.
  private readonly gradient = (
    direction: GradientDirection,
    from: number,
    to: number,
  ): FillGradient => {
    const key = `${direction}:${from}:${to}`;
    this.taking.push(key);
    return gradients.acquire(key, () => makeGradient(direction, from, to));
  };

  // Runs a drawing that replaces the one that took the gradients `before`:
  // returns those it takes and gives back the old ones (after, so the ones
  // both use are not let go in between).
  private redraw(before: readonly string[], draw: () => void): string[] {
    const taken: string[] = [];
    this.taking = taken;
    draw();
    this.taking = [];
    gradients.release(before);
    return taken;
  }

  // Forces the next draw to redo everything (e.g. after fonts loaded).
  invalidate(): void {
    this.shapeKey = "";
    this.labelKey = "";
    this.iconKey = "";
  }

  draw(node: StyledNode, dark: boolean, options: DrawOptions = {}): void {
    const { alpha = 1, textResolution = 1, hideLabel = false, gaps = [], image } = options;
    this.root.alpha = alpha;
    const { text: _text, ...shape } = node;
    const tie = options.tie ?? null;
    const leader = options.callout?.leader ?? null;
    const casing = !!options.casing;
    // A curved line's path also follows the directions its ends leave in.
    const curve = curveOf(node);
    const bearing = curve ? [curve.start, curve.end] : null;
    const shapeKey = JSON.stringify([shape, dark, gaps, tie, leader, casing, bearing]);
    if (shapeKey !== this.shapeKey) {
      this.shapeKey = shapeKey;
      this.casing = casing;
      this.shapeGradients = this.redraw(this.shapeGradients, () => {
        this.drawShape(node, dark, gaps);
        this.drawTie(node, tie);
        this.drawLeader(node, leader);
      });
    }
    const surface = options.surface ?? canvasBackground(dark);
    const byline = options.byline ?? "";
    const sheet = options.sheet ?? null;
    const ports = options.ports ?? null;
    const portTags = options.portTags ?? null;
    const steps = options.steps ?? null;
    const callout = options.callout ?? null;
    const footnotes = options.footnotes ?? null;
    const sheetLink = options.sheetLink ?? null;
    const locks = options.locks ?? null;
    const selectedLane = options.lanes?.selected ?? null;
    const tableExtras = options.table ?? null;
    const sequenceExtras = options.sequence ?? null;
    const mindExtras = options.mindmap ?? null;
    const bundleExtras = options.bundle ?? null;
    const sequenceIcons =
      node.type === "sequence"
        ? (sequenceExtras?.participants ?? node.sequence?.participants ?? []).map(
            (participant) => participant.icons?.map((id) => image?.(id)?.uid ?? null) ?? [],
          )
        : [];
    const labelKey = JSON.stringify([
      node,
      bearing,
      dark,
      textResolution,
      hideLabel,
      surface,
      byline,
      sheet,
      ports,
      portTags,
      steps,
      callout,
      footnotes,
      sheetLink,
      locks,
      selectedLane,
      tableExtras,
      sequenceExtras,
      sequenceIcons,
      mindExtras,
      options.er,
      options.containerWeight,
      bundleExtras,
    ]);
    if (labelKey !== this.labelKey) {
      this.labelKey = labelKey;
      this.legendSize = null;
      this.drawLabel(node, dark, textResolution, hideLabel, surface);
      this.drawDecor(node, textResolution, byline);
      this.drawSheet(node, textResolution, sheet);
      this.drawPorts(node, textResolution, ports);
      this.drawPortTags(node, textResolution, portTags);
      this.drawMeta(node, textResolution);
      this.drawStepMarker(node, textResolution);
      this.drawStepsList(node, textResolution, steps);
      this.drawCalloutDecor(node, textResolution, callout);
      this.drawFootnoteLetters(node, textResolution, footnotes);
      this.drawSheetLink(node, textResolution, sheetLink);
      this.drawZoneTag(node, textResolution);
      this.drawContainerTag(node, textResolution, options.containerWeight);
      this.drawLaneHeaders(node, textResolution, selectedLane);
      this.drawTableContent(node, textResolution, tableExtras);
      if (bundleExtras) this.drawTrunks(bundleExtras);
      // A diagram is laid out in its own units from its corner and drawn
      // scaled about it (diagram.ts), its words rasterized for that scale.
      const diagram =
        node.type === "sequence" || node.type === "mindmap" || node.type === "datamodel"
          ? node
          : null;
      const scale = diagram ? diagramScale(diagram) : 1;
      const corner = diagram && scale !== 1 ? { x: diagram.x, y: diagram.y } : { x: 0, y: 0 };
      this.decor.pivot.set(corner.x, corner.y);
      this.decor.position.set(corner.x, corner.y);
      this.decor.scale.set(scale);
      const decorResolution = Math.min(16, Math.max(1, textResolution * scale));
      // (Their old drawing went with the decor's children in drawDecor.)
      this.decorGradients = this.redraw(this.decorGradients, () => {
        if (node.type === "datamodel")
          drawEr(
            this.decor,
            node.er ?? parseEr(null),
            node,
            decorResolution,
            dark,
            options.er ?? null,
          );
        if (node.type === "mindmap") {
          drawMindmap(
            this.decor,
            layoutMindmap(node.mindmap ?? parseMindmap(null), node),
            decorResolution,
            mindExtras ?? { selection: null, editing: null, links: {} },
            this.gradient,
          );
        }
        if (node.type === "sequence") {
          const settings = node.sequence ?? parseSequence(null);
          const names = sequenceExtras?.names ?? {};
          const named = {
            ...settings,
            participants: sequenceExtras?.participants
              ? [...sequenceExtras.participants]
              : settings.participants.map((p) =>
                  names[p.id] ? { ...p, name: names[p.id] as string } : p,
                ),
          };
          drawSequence(
            this.decor,
            layoutSequence(named, node),
            decorResolution,
            sequenceExtras?.selection ?? null,
            this.gradient,
            image,
          );
        }
      });
      this.drawLocks(node, textResolution, locks);
    }
    this.drawIcons(node, image);
  }

  // A shape's icons: a row of sprites from the icon corner (iconBoxes), each
  // image fitted into its square keeping its proportions — on its badge
  // when it has one (icon-look.ts).
  private drawIcons(node: StyledNode, image: DrawOptions["image"]): void {
    if (node.type === "line" || !node.icons || !image) {
      if (this.iconKey !== "") {
        this.iconKey = "";
        this.clearIcons();
      }
      return;
    }
    const { iconSize, iconCorner, iconFlow } = node.style;
    const boxes = iconBoxes(node, node.icons.length, iconSize, iconCorner, iconFlow);
    const icons = boxes.map((_, i) => {
      const id = node.icons?.[i] ?? "";
      const look = node.iconLooks?.[id] ?? PLAIN_LOOK;
      const color = look.color ? toCss(resolveColor(look.color, false)) : undefined;
      return { look, texture: image(id, color) };
    });
    const key = JSON.stringify([
      boxes,
      icons.map(({ look, texture }) => [look, texture?.uid ?? null]),
    ]);
    if (key === this.iconKey) {
      return;
    }
    this.iconKey = key;
    this.clearIcons();
    boxes.forEach((box, i) => {
      const icon = icons[i];
      if (!icon) {
        return;
      }
      const { look, texture } = icon;
      const outline = badgeOutline(look.badge, box);
      if (outline) {
        const fill = resolveColor(look.fill ?? BADGE_FILL, false);
        const badge = new Graphics().poly(outline.flatMap((p) => [p.x, p.y])).fill({
          color: fill,
          alpha: colorAlpha(look.fill ?? BADGE_FILL),
        });
        // A light badge gets a hairline so it does not melt into the paper.
        if (luminance(fill) > 0.85) {
          badge.stroke({ width: 0.75, color: 0x28211d, alpha: 0.18 });
        }
        this.icons.addChild(badge);
      }
      if (!texture) {
        return;
      }
      const glyph = glyphBox(look, box);
      const sprite = new Sprite(texture);
      const scale = Math.min(glyph.width / texture.width, glyph.height / texture.height);
      sprite.scale.set(scale);
      sprite.position.set(
        glyph.x + (glyph.width - texture.width * scale) / 2,
        glyph.y + (glyph.height - texture.height * scale) / 2,
      );
      this.icons.addChild(sprite);
    });
  }

  // Sprites and badges only: the textures belong to the image cache.
  private clearIcons(): void {
    for (const child of this.icons.removeChildren()) {
      child.destroy();
    }
  }

  private drawLabel(
    node: StyledNode,
    dark: boolean,
    resolution: number,
    hidden: boolean,
    surface: number,
  ): void {
    this.underline.clear();
    this.labelBackground.clear();
    this.clearRich();
    this.labelRect = null;
    this.labelPatch = null;
    // A frame's text is its name, drawn above it by the editor (screen size);
    // a zone's is on its tag (drawZoneTag).
    // A line's label being edited keeps its patch (sized to the words typed
    // so far): the field over it is clear (editor.ts).
    const editingLine = hidden && node.type === "line";
    if (
      (node.text.trim() === "" && !editingLine) ||
      (hidden && !editingLine) ||
      node.type === "frame" ||
      node.type === "zone" ||
      node.type === "container" ||
      node.type === "lanes" ||
      node.type === "table" ||
      node.type === "sequence" ||
      node.type === "mindmap" ||
      node.type === "datamodel"
    ) {
      this.label.visible = false;
      return;
    }
    if (node.type !== "line" && usesRichLabel(node)) {
      this.label.visible = false;
      this.drawRich(node, node.rich ?? richFromPlain(node.text), dark, resolution);
      return;
    }
    const { style } = node;
    const isLine = node.type === "line";
    const color = isLine ? resolveColor(style.textColor, dark) : resolveTextColor(style, dark);
    const laid = plainLabelLayout(node, color);
    const { origin } = laid;
    this.label.visible = !hidden;
    this.label.style = laid.style;
    this.label.text = node.text;
    this.label.resolution = resolution;
    this.label.position.set(origin.x, origin.y);
    this.labelRect = { x: origin.x, y: origin.y, width: laid.width, height: laid.height };
    if (isLine) {
      // A patch of what is under it, so the line does not strike through the text.
      const patch = lineLabelPatch(
        origin,
        laid.width,
        laid.height,
        style.fontSize,
        style.lineHeight,
      );
      this.labelPatch = patch;
      this.labelBackground
        .roundRect(patch.x, patch.y, patch.width, patch.height, LABEL_PATCH_RADIUS)
        .fill(surface)
        .stroke({ width: 1, color: LABEL_PATCH_BORDER, alignment: 1 });
    }
    if (hidden) return;
    // A translucent text colour fades the label as a whole.
    this.label.alpha = colorAlpha(style.textColor);
    this.underline.alpha = this.label.alpha;
    if (style.underline) {
      for (const [a, b] of underlineSegments(
        origin,
        laid.lineWidths,
        style.fontSize,
        laid.align,
        style.lineHeight,
      )) {
        this.underline.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
      this.underline.stroke({ width: Math.max(1, style.fontSize / 14), color });
    }
  }

  private clearRich(): void {
    this.richBackground.clear();
    this.richLines.clear();
    for (const child of this.richText.removeChildren()) {
      child.destroy();
    }
    this.links = [];
    this.tasks = [];
  }

  // A formatted label: laid out by `layoutRich` in the label box, each piece
  // of a line with its own marks.
  private drawRich(
    node: StyledNode & { type: Exclude<StyledNode["type"], "line"> },
    rich: readonly RichParagraph[],
    dark: boolean,
    resolution: number,
  ): void {
    const { style } = node;
    const base = resolveTextColor(style, dark);
    const { layout, origin, styleFor, ownBaseline } = richLabelLayout(node, rich, base);
    const alpha = colorAlpha(style.textColor);
    for (const line of layout.lines) {
      const offset =
        style.textAlign === "left"
          ? 0
          : style.textAlign === "right"
            ? layout.width - line.width
            : (layout.width - line.width) / 2;
      const left = origin.x + offset;
      const top = origin.y + line.y;
      const baseline = top + line.baseline;
      if (line.marker?.check) {
        // A task's box, centred on the line's first row.
        const size = line.marker.width;
        const box = {
          x: left + line.marker.x - size,
          y: top + (style.fontSize * style.lineHeight - size) / 2,
          width: size,
          height: size,
        };
        if (line.marker.check === "done") {
          this.richLines.roundRect(box.x, box.y, size, size, 3).fill({ color: base, alpha });
        } else {
          this.richLines
            .roundRect(box.x + 0.75, box.y + 0.75, size - 1.5, size - 1.5, 2.5)
            .stroke({ width: 1.5, color: base, alpha: alpha * 0.7 });
        }
        this.tasks.push({ box, paragraph: line.marker.paragraph ?? 0 });
      } else if (line.marker) {
        const marker = new Text({ text: line.marker.text, style: styleFor({}, base) });
        marker.resolution = resolution;
        marker.alpha = alpha;
        marker.position.set(left + line.marker.x - line.marker.width, baseline - ownBaseline({}));
        this.richText.addChild(marker);
      }
      for (const segment of line.segments) {
        const fill = segment.color
          ? resolveColor(segment.color, dark)
          : segment.href
            ? LINK_COLOR
            : base;
        const x = left + segment.x;
        const size = segment.fontSize;
        // The piece's own line box (code's is smaller, like its letters).
        const boxTop = top + segment.y;
        const boxHeight = pieceSize(segment, style.fontSize) * style.lineHeight;
        const thickness = Math.max(1, size / 14);
        if (segment.bg || segment.code) {
          const height = segment.code ? size * 1.15 : boxHeight;
          this.richBackground
            .roundRect(
              x - (segment.code ? 2 : 0),
              boxTop + (boxHeight - height) / 2,
              segment.width + (segment.code ? 4 : 0),
              height,
              segment.code ? 3 : 2,
            )
            .fill(
              segment.bg
                ? { color: resolveColor(segment.bg, dark), alpha: colorAlpha(segment.bg) }
                : CODE_BACKGROUND,
            );
        }
        const text = new Text({ text: segment.text, style: styleFor(segment, fill) });
        text.resolution = resolution;
        text.alpha = (segment.color ? colorAlpha(segment.color) : alpha) * (line.done ? 0.7 : 1);
        text.position.set(x, boxTop);
        this.richText.addChild(text);
        // Underlines and strikes fade with their words.
        if (segment.u || segment.href || (style.underline && !segment.code)) {
          const y = baseline + size * 0.12;
          this.richLines
            .moveTo(x, y)
            .lineTo(x + segment.width, y)
            .stroke({ width: thickness, color: fill, alpha: text.alpha });
        }
        if (segment.s || line.done) {
          const y = baseline - size * 0.28;
          this.richLines
            .moveTo(x, y)
            .lineTo(x + segment.width, y)
            .stroke({ width: thickness, color: fill, alpha: text.alpha });
        }
        if (segment.href) {
          this.links.push({
            box: { x, y: top, width: segment.width, height: line.height },
            href: segment.href,
          });
        }
      }
    }
    this.labelRect = { x: origin.x, y: origin.y, width: layout.width, height: layout.height };
  }

  private drawShape(node: StyledNode, dark: boolean, gaps: readonly Gap[]): void {
    if (node.type === "sticker") {
      this.drawSticker(node);
      return;
    }
    if (node.type === "callout") {
      this.drawCalloutBox(node);
      return;
    }
    if (node.type === "container") {
      this.drawContainer(node);
      return;
    }
    if (node.type === "zone") {
      this.drawZone(node);
      return;
    }
    if (node.type === "lanes") {
      this.drawLanes(node);
      return;
    }
    if (node.type === "table") {
      this.drawTableBox(node);
      return;
    }
    if (
      node.type === "steps" ||
      node.type === "sequence" ||
      node.type === "mindmap" ||
      node.type === "datamodel"
    ) {
      for (const graphics of [
        this.shadow,
        this.fill,
        this.pattern,
        this.patternMask,
        this.stroke,
      ]) {
        graphics.clear();
      }
      this.shadow.visible = false;
      this.pattern.mask = null;
      this.patternMask.visible = false;
      this.fill.alpha = 1;
      this.stroke.alpha = 1;
      this.fill.rect(node.x, node.y, node.width, node.height).fill(0xffffff);
      return;
    }
    const { style } = node;
    const strokeColor = resolveColor(style.strokeColor, dark);
    const fillColor = resolveColor(style.fillColor, dark);
    for (const graphics of [this.shadow, this.fill, this.pattern, this.patternMask, this.stroke]) {
      graphics.clear();
    }

    const outline = nodeOutline(node, style.radius);
    const isLine = node.type === "line";
    // Replicas: copies of the outline behind, down and to the right.
    if (node.type !== "line" && node.replicas) {
      for (let k = stackDepth(node.replicas); k >= 1; k--) {
        const copy = outline.points.map((p) => ({
          x: p.x + STACK_STEP * k,
          y: p.y + STACK_STEP * k,
        }));
        this.fill.poly(flat(copy)).fill(style.fillStyle === "none" ? 0xffffff : fillColor);
        strokeOutline(this.fill, { points: copy, closed: true }, style, strokeColor);
      }
    }
    const patterned = !isLine && ["hatch", "crosshatch", "dots"].includes(style.fillStyle);
    if (isLine) {
      if (this.casing) {
        this.fill
          .poly(flat(outline.points), false)
          .stroke({ width: style.strokeWidth + 3, color: 0xffffff, join: "round", cap: "round" });
      }
      drawLine(this.stroke, outline, style, strokeColor, gaps);
    } else if (node.type === "shape") {
      this.drawLibraryShape(node, dark, fillColor, strokeColor, patterned);
    } else {
      if (style.fillStyle === "solid") {
        this.fill.poly(flat(outline.points)).fill(fillColor);
      } else if (style.fillStyle === "gradient") {
        this.fill
          .poly(flat(outline.points))
          .fill(this.gradient(style.gradientDirection, fillColor, resolveGradientEnd(style, dark)));
      } else if (patterned) {
        this.patternMask.poly(flat(outline.points)).fill(0xffffff);
        drawPattern(this.pattern, nodeBounds(node), style.fillStyle, fillColor);
      }
      strokeOutline(this.stroke, outline, style, strokeColor);
    }
    this.pattern.mask = patterned ? this.patternMask : null;
    this.patternMask.visible = patterned;
    // Translucent colours (#rrggbbaa): the fill and the stroke (with its
    // arrowheads and fades) as wholes, so overlaps inside them do not darken.
    const fillAlpha = colorAlpha(style.fillColor);
    this.fill.alpha = fillAlpha;
    this.pattern.alpha = fillAlpha;
    this.stroke.alpha = colorAlpha(style.strokeColor);

    this.shadow.visible = style.shadow;
    if (style.shadow) {
      // A silhouette of what is opaque: solid/gradient fill plus the stroke
      // (patterns are see-through, a solid shadow would show between the lines).
      if (!isLine && isOpaqueFill(style)) {
        this.shadow.poly(flat(outline.points)).fill(SHADOW_COLOR);
      }
      if (isLine) {
        drawLine(this.shadow, outline, { ...style, strokeStyle: "solid" }, SHADOW_COLOR, gaps);
      } else if (style.strokeStyle !== "none") {
        strokeOutline(this.shadow, outline, { ...style, strokeStyle: "solid" }, SHADOW_COLOR);
      }
      const look = SHADOWS[isLine ? "line" : "sheet"];
      this.shadow.position.set(look.x, look.y);
      this.shadow.alpha = dark ? look.alpha.dark : look.alpha.light;
      this.shadowBlur = look.blur;
      if (!this.blur) {
        this.blur = new BlurFilter({ strength: look.blur, quality: 2 });
      }
      this.blur.strength = look.blur;
      // Pixi pads by 2× strength, which clips the tail of the blur.
      this.blur.padding = look.blur * 4;
      this.shadow.filters = [this.blur];
    } else {
      this.shadow.filters = [];
    }
  }

  // A library shape (shapes.ts): its marks in order — when both colours are
  // opaque each covers the ones before it (the front person of «Группа»
  // hides the ones behind) —, filled with the block's fill and the two face
  // tones made from it, the body outlined in the block's border style and
  // the details solid; a faint shadow on the ground under it.
  private drawLibraryShape(
    node: StyledNode & ShapeNode,
    dark: boolean,
    fillColor: number,
    strokeColor: number,
    patterned: boolean,
  ): void {
    const { style } = node;
    const drawing = shapeDrawing(node.kind ?? "process", node);
    const opaque = isOpaqueFill(style);
    const tones = shapeTones(fillColor, strokeColor);
    const own =
      style.fillStyle === "gradient"
        ? this.gradient(style.gradientDirection, fillColor, resolveGradientEnd(style, dark))
        : null;
    const inOrder =
      opaque && colorAlpha(style.fillColor) === 1 && colorAlpha(style.strokeColor) === 1;
    const fills = inOrder ? this.stroke : this.fill;
    if (opaque) {
      const { x, y, rx, ry } = drawing.shadow;
      fills.ellipse(x, y, rx, ry).fill({ color: GROUND_SHADOW, alpha: 0.07 });
    }
    const outlined = style.strokeStyle !== "none";
    for (const mark of drawing.marks) {
      const stroke = mark.stroke ?? "border";
      for (const path of mark.paths) {
        const points = flat(path.points);
        if (mark.fill === "border") {
          this.stroke.poly(points).fill(strokeColor);
        } else if (mark.fill && patterned) {
          this.patternMask.poly(points).fill(0xffffff);
        } else if (mark.fill && opaque) {
          const fill =
            mark.fill !== "fill"
              ? tones[mark.fill]
              : (own ?? (mark.gradient ? this.gradient("south", tones.top, fillColor) : fillColor));
          fills.poly(points).fill(fill);
        }
        if (stroke === "none" || !outlined || (stroke === "white" && !opaque)) continue;
        if (mark.body) {
          strokeOutline(this.stroke, path, style, strokeColor);
        } else {
          this.stroke.poly(points, path.closed).stroke({
            width: style.strokeWidth * (mark.width ?? 1),
            color: stroke === "white" ? 0xffffff : strokeColor,
            alpha: mark.alpha ?? 1,
            join: "round",
            cap: "round",
          });
        }
      }
    }
    if (patterned) {
      drawPattern(this.pattern, nodeBounds(node), style.fillStyle, fillColor);
    }
  }

  // A sticker: a sheet with its corner folded up, no border (a hairline for
  // the white one), lifted off the page by a soft far shadow and a crisp
  // near one (the design's two drop shadows).
  private drawSticker(node: StyledNode & ShapeNode): void {
    for (const graphics of [this.shadow, this.fill, this.pattern, this.patternMask, this.stroke]) {
      graphics.clear();
    }
    this.pattern.mask = null;
    this.patternMask.visible = false;
    this.fill.alpha = 1;
    this.stroke.alpha = 1;
    const note = node.note ?? parseNote(null);
    const fill = resolveColor(STICKER_TONES[note.color].fill, false);
    const outline = stickerOutline(node);
    this.shadow.visible = true;
    this.shadow.poly(flat(outline)).fill(SHADOW_COLOR);
    this.shadow.position.set(0, STICKER_SHADOW.y);
    this.shadow.alpha = STICKER_SHADOW.alpha;
    this.shadowBlur = STICKER_SHADOW.blur;
    if (!this.blur) {
      this.blur = new BlurFilter({ strength: STICKER_SHADOW.blur, quality: 2 });
    }
    this.blur.strength = STICKER_SHADOW.blur;
    this.blur.padding = STICKER_SHADOW.blur * 4;
    this.shadow.filters = [this.blur];
    this.fill
      .poly(flat(outline.map((p) => ({ x: p.x, y: p.y + 1 }))))
      .fill({ color: GROUND_SHADOW, alpha: 0.1 });
    this.fill.poly(flat(outline)).fill(fill);
    if (note.color === "white") {
      this.stroke
        .poly(flat(outline), true)
        .stroke({ width: 1, color: resolveColor(WHITE_STICKER_BORDER, false), alignment: 1 });
    }
    // The fold: lit at its corner, darker towards its edge, with a faint
    // shadow up and left; its right-angle corner rounded.
    const [a, b, c] = stickerFold(node) as [Point, Point, Point];
    const r = Math.min(7, (b.x - a.x) / 3);
    const fold = (g: Graphics, dx: number, dy: number) =>
      g
        .moveTo(a.x + r + dx, a.y + dy)
        .lineTo(b.x + dx, b.y + dy)
        .lineTo(c.x + dx, c.y + dy)
        .lineTo(a.x + dx, a.y + r + dy)
        .quadraticCurveTo(a.x + dx, a.y + dy, a.x + r + dx, a.y + dy)
        .closePath();
    fold(this.stroke, -1, -1).fill({ color: GROUND_SHADOW, alpha: 0.14 });
    fold(this.stroke, 0, 0).fill(foldGradient(fill));
  }

  // The dashed tie from a sticker to the element it is attached to, a dot
  // where it meets the element.
  private drawTie(node: StyledNode, tie: { from: Point; to: Point } | null): void {
    this.tieLine.clear();
    if (node.type !== "sticker" || !tie) {
      return;
    }
    const color = resolveColor(STICKER_TONES[(node.note ?? parseNote(null)).color].tie, false);
    const { from, to } = tie;
    const dx = to.x - from.x;
    const c1 = { x: from.x + dx * 0.45, y: from.y };
    const c2 = { x: from.x + dx * 0.6, y: to.y };
    const points: Point[] = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const u = 1 - t;
      points.push({
        x: u * u * u * from.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * to.x,
        y: u * u * u * from.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * to.y,
      });
    }
    for (const segment of dashSegments({ points, closed: false }, [4, 3])) {
      this.tieLine.poly(flat(segment), false);
    }
    this.tieLine.stroke({ width: 1.25, color, cap: "butt" });
    this.tieLine.circle(to.x, to.y, 3).fill(color);
  }

  // A sticker's «Агент» label and its footer: the author's initial on a
  // light disc and «Ирина К. · вчера».
  private drawDecor(node: StyledNode, resolution: number, byline: string): void {
    for (const child of this.decor.removeChildren()) {
      child.destroy();
    }
    if (node.type !== "sticker") {
      return;
    }
    const note = node.note ?? parseNote(null);
    const color = resolveColor(STICKER_TONES[note.color].text, false);
    const [top, , bottom, left] = STICKER_PADDING;
    const text = (words: string, size: number, weight: string, alpha: number) => {
      const piece = new Text({
        text: words,
        style: new TextStyle({
          fontFamily: FONT_STACKS.sans,
          fontSize: size,
          fontWeight: weight as "400",
          fill: color,
          letterSpacing: weight === "700" && size === 11 ? 0.44 : 0,
        }),
      });
      piece.resolution = resolution;
      piece.alpha = alpha;
      this.decor.addChild(piece);
      return piece;
    };
    if (note.agent) {
      text("АГЕНТ", 11, "700", 0.8).position.set(node.x + left, node.y + top);
    }
    if (hasFooter(note) && byline) {
      const cy = node.y + node.height - bottom - 9;
      const disc = new Graphics()
        .circle(node.x + left + 9, cy, 9)
        .fill({ color: 0xffffff, alpha: 0.6 });
      disc.alpha = 0.75;
      this.decor.addChild(disc);
      const initial = text((note.author?.name.trim()[0] ?? "?").toUpperCase(), 9.5, "700", 0.75);
      initial.anchor.set(0.5);
      initial.position.set(node.x + left + 9, cy);
      const words = text(byline, 11, "400", 0.75);
      words.anchor.set(0, 0.5);
      words.position.set(node.x + left + 24, cy);
    }
  }

  private drawContainer(node: StyledNode & ShapeNode): void {
    for (const graphics of [this.shadow, this.fill, this.pattern, this.patternMask, this.stroke])
      graphics.clear();
    this.shadow.visible = false;
    this.pattern.mask = null;
    this.patternMask.visible = false;
    this.fill.alpha = 1;
    this.stroke.alpha = 1;
    const settings = parseContainer(node.container);
    const color = resolveColor(settings.color, false);
    const outline = nodeOutline(node, 8);
    if (settings.fill) this.fill.poly(flat(outline.points)).fill({ color, alpha: 0.07 });
    if (settings.border === "dashed") {
      for (const dash of dashSegments(outline, [6, 4])) this.stroke.poly(flat(dash), false);
    } else if (settings.border === "solid") this.stroke.poly(flat(outline.points), true);
    if (settings.border !== "none") this.stroke.stroke({ width: 1.5, color, cap: "butt" });
  }

  private drawContainerTag(node: StyledNode, resolution: number, weight?: number): void {
    if (node.type !== "container") return;
    const settings = parseContainer(node.container);
    if (!settings.cornerLabel) return;
    const color = resolveColor(settings.color, false);
    const zone = settings.zone !== "none" ? ZONE_INFO[settings.zone].name : "";
    const text = new Text({
      text: containerCaption(node.text, weight),
      style: new TextStyle({
        fontFamily: FONT_STACKS.sans,
        fontSize: 12,
        fontWeight: "600",
        fill: 0x3b3430,
      }),
    });
    text.resolution = resolution;
    const tag = zone
      ? new Text({
          text: zone,
          style: new TextStyle({ fontFamily: FONT_STACKS.mono, fontSize: 10, fill: color }),
        })
      : null;
    if (tag)
      while (tag.width > Math.max(24, node.width * 0.4) && tag.text.length > 2)
        tag.text = `${tag.text.slice(0, -2)}…`;
    const available = Math.max(24, node.width - 32 - (tag ? tag.width + 20 : 0));
    const full = text.text;
    while (text.width > available && text.text.length > 2) text.text = `${text.text.slice(0, -2)}…`;
    if (full !== text.text) text.eventMode = "none";
    text.position.set(node.x + 16, node.y + 12);
    this.decor.addChild(text);
    if (tag) {
      tag.resolution = resolution;
      tag.position.set(node.x + node.width - tag.width - 16, node.y + 13);
      const pill = new Graphics()
        .roundRect(tag.x - 6, tag.y - 3, tag.width + 12, tag.height + 6, 4)
        .fill({ color, alpha: 0.1 });
      this.decor.addChild(pill, tag);
    }
  }

  // A security zone: its kind's tint inside a dashed boundary.
  private drawZone(node: StyledNode & ShapeNode): void {
    for (const graphics of [this.shadow, this.fill, this.pattern, this.patternMask, this.stroke]) {
      graphics.clear();
    }
    this.shadow.visible = false;
    this.pattern.mask = null;
    this.patternMask.visible = false;
    this.fill.alpha = 1;
    this.stroke.alpha = 1;
    const info = ZONE_INFO[(node.zone ?? parseZone(null)).kind];
    const outline = nodeOutline(node, ZONE_RADIUS);
    this.fill.poly(flat(outline.points)).fill(resolveColor(info.fill, false));
    for (const dash of dashSegments(outline, [5, 4])) {
      this.stroke.poly(flat(dash), false);
    }
    this.stroke.stroke({ width: 1.5, color: resolveColor(info.border, false), cap: "butt" });
  }

  // A bus has a uniform stroke, without junction dots or link counters; a
  // head at the block where its links have one there.
  private drawTrunks(bundle: NonNullable<DrawOptions["bundle"]>): void {
    const g = new Graphics();
    const { color, width } = bundle;
    for (const trunk of bundle.trunks) {
      const [tip, from] = trunk.points as [Point, Point];
      const head = trunk.arrow && from ? arrowHead(trunk.arrow, tip, from, width) : null;
      const path = head ? insetPath(trunk.points, head.inset, 0) : trunk.points;
      g.poly(flat(roundedPolyline(path, bundle.radius)), false).stroke({
        width,
        color,
        join: "round",
        cap: "round",
      });
      if (head?.shape) drawHead(g, head.shape, width, color);
    }
    this.decor.addChild(g);
  }

  // A table: white with a tinted header, hairlines between the rows, a
  // faint shadow.
  private drawTableBox(node: StyledNode & ShapeNode): void {
    for (const graphics of [this.shadow, this.fill, this.pattern, this.patternMask, this.stroke]) {
      graphics.clear();
    }
    this.shadow.visible = false;
    this.pattern.mask = null;
    this.patternMask.visible = false;
    this.fill.alpha = 1;
    this.stroke.alpha = 1;
    const table = node.table ?? parseTable(null);
    const tone = tableTone(table);
    const outline = nodeOutline(node, TABLE_RADIUS);
    this.fill.poly(flat(outline.points)).fill(0xffffff);
    // The header: the box's top, rounded at its corners only.
    const r = TABLE_RADIUS;
    const header = Math.min(TABLE_HEADER, node.height);
    this.fill
      .moveTo(node.x, node.y + header)
      .lineTo(node.x, node.y + r)
      .arcTo(node.x, node.y, node.x + r, node.y, r)
      .lineTo(node.x + node.width - r, node.y)
      .arcTo(node.x + node.width, node.y, node.x + node.width, node.y + r, r)
      .lineTo(node.x + node.width, node.y + header)
      .closePath()
      .fill(resolveColor(tone.header, false));
    const rule = resolveColor(TABLE_COLORS.rule, false);
    const rows = Math.round((node.height - header) / TABLE_ROW);
    for (let i = 1; i < rows; i++) {
      const y = node.y + header + i * TABLE_ROW;
      this.fill.rect(node.x + 1, y - 0.5, node.width - 2, 1).fill(rule);
    }
    this.fill
      .rect(node.x, node.y + header - 0.5, node.width, 1)
      .fill(resolveColor(tone.border, false));
    this.stroke.poly(flat(outline.points), true).stroke({
      width: 1,
      color: resolveColor(tone.border, false),
      alignment: 0.5,
    });
  }

  // A table's words (the name, the schema, the columns with their keys and
  // types, «+ ещё N колонок») and the relations from its foreign keys.
  private drawTableContent(
    node: StyledNode,
    resolution: number,
    extras: { relations: readonly Relation[]; highlight: readonly string[] } | null,
  ): void {
    if (node.type !== "table") return;
    const table = node.table ?? parseTable(null);
    const mono = FONT_STACKS.mono;
    const ink = resolveColor(TABLE_COLORS.text, false);
    const muted = resolveColor(TABLE_COLORS.muted, false);
    const back = new Graphics();
    const g = new Graphics();
    this.decor.addChild(back, g);
    const label = (value: string, size: number, weight: string, color: number, family = mono) => {
      const t = new Text({
        text: value,
        style: new TextStyle({
          fontFamily: family,
          fontSize: size,
          fontWeight: weight as "400",
          fill: color,
        }),
      });
      t.resolution = resolution;
      this.decor.addChild(t);
      return t;
    };
    // The header: a table glyph, the name, the schema on the right.
    const hx = node.x + 10;
    const hy = node.y + TABLE_HEADER / 2;
    g.roundRect(hx, hy - 5.5, 11, 11, 1.5)
      .moveTo(hx, hy - 1.5)
      .lineTo(hx + 11, hy - 1.5)
      .moveTo(hx + 4, hy - 1.5)
      .lineTo(hx + 4, hy + 5.5)
      .stroke({ width: 1.3, color: ink });
    const schema = table.schema ? label(table.schema, 10.5, "400", muted, FONT_STACKS.sans) : null;
    const room = node.width - 37 - (schema ? schema.width + 16 : 10);
    const name = label(
      ellipsize(table.name, room, (value) => value.length * 7.6),
      12.5,
      "600",
      ink,
    );
    name.position.set(node.x + 27, hy - name.height / 2);
    if (schema)
      schema.position.set(node.x + node.width - 10 - schema.width, hy - schema.height / 2);
    const { columns, more } = visibleColumns(table);
    const highlight = new Set(extras?.highlight ?? []);
    columns.forEach((column, i) => {
      const top = node.y + TABLE_HEADER + i * TABLE_ROW;
      const mid = top + TABLE_ROW / 2;
      if (highlight.has(column.id)) {
        back
          .rect(node.x + 1, top + 0.5, node.width - 2, TABLE_ROW - 1)
          .fill(resolveColor(TABLE_COLORS.highlight, false));
      }
      const type = label(column.type, 11.5, "400", muted);
      const typeWidth = Math.max(62, type.width);
      type.position.set(node.x + node.width - 10 - type.width, mid - type.height / 2);
      let right = node.x + node.width - 10 - typeWidth - 6;
      for (const key of [column.fk ? "FK" : null, column.pk ? "PK" : null]) {
        if (!key) continue;
        const colors = key === "PK" ? TABLE_COLORS.pk : TABLE_COLORS.fk;
        const badge = label(key, 9.5, "600", resolveColor(colors.text, false));
        const width = badge.width + 8 + (key === "PK" ? 13 : 0);
        right -= width;
        back.roundRect(right, mid - 8, width, 16, 3).fill(resolveColor(colors.fill, false));
        badge.position.set(right + width - 4 - badge.width, mid - badge.height / 2);
        if (key === "PK") {
          // A key: its bow and its bit.
          const kx = right + 4;
          const ky = mid - 5.5;
          const k = 11 / 24;
          g.circle(kx + 8 * k, ky + 15 * k, 4 * k)
            .moveTo(kx + 11 * k, ky + 12 * k)
            .lineTo(kx + 20 * k, ky + 3 * k)
            .moveTo(kx + 17 * k, ky + 6 * k)
            .lineTo(kx + 20 * k, ky + 9 * k)
            .stroke({ width: 1.1, color: resolveColor(colors.text, false), cap: "round" });
        }
        right -= 6;
      }
      const nameRoom = right - (node.x + 10);
      const columnName = label(
        ellipsize(column.name, nameRoom, (value) => value.length * 6.9),
        11.5,
        column.pk ? "700" : "500",
        ink,
      );
      columnName.position.set(node.x + 10, mid - columnName.height / 2);
    });
    if (more > 0 || table.collapsed) {
      const top = node.y + TABLE_HEADER + columns.length * TABLE_ROW;
      const count = table.columns.length;
      const words = table.collapsed
        ? `${count} ${plural(count, ["колонка", "колонки", "колонок"])} · развернуть`
        : `+ ещё ${more} ${plural(more, ["колонка", "колонки", "колонок"])}`;
      const t = label(words, 11, "400", muted, FONT_STACKS.sans);
      t.position.set(node.x + 10, top + (TABLE_ROW - t.height) / 2);
    }
    // The relations from this table's foreign keys.
    const relations = extras?.relations ?? [];
    if (relations.length > 0) {
      const lines = new Graphics();
      for (const relation of relations) {
        lines.poly(flat(relation.path), false);
        for (const [a, b] of relationMarks(relation)) lines.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
      lines.stroke({
        width: 1.5,
        color: resolveColor(TABLE_COLORS.relation, false),
        join: "round",
      });
      this.decor.addChild(lines);
    }
  }

  // Swimlanes: alternating rows (columns) with a tinted header, hairlines.
  private drawLanes(node: StyledNode & ShapeNode): void {
    for (const graphics of [this.shadow, this.fill, this.pattern, this.patternMask, this.stroke]) {
      graphics.clear();
    }
    this.shadow.visible = false;
    this.pattern.mask = null;
    this.patternMask.visible = false;
    this.fill.alpha = 1;
    this.stroke.alpha = 1;
    const settings = node.lanes ?? parseLanes(null);
    const border = resolveColor(LANE_COLORS.border, false);
    for (const lane of laneBoxes(node, settings)) {
      const { box, header } = lane;
      this.fill
        .rect(box.x, box.y, box.width, box.height)
        .fill(resolveColor(lane.index % 2 === 0 ? LANE_COLORS.odd : LANE_COLORS.even, false));
      this.fill
        .rect(header.x, header.y, header.width, header.height)
        .fill(resolveColor(LANE_COLORS.header, false));
      this.stroke.rect(box.x, box.y, box.width, box.height);
      if (settings.vertical) {
        this.stroke
          .moveTo(header.x, header.y + header.height)
          .lineTo(header.x + header.width, header.y + header.height);
      } else {
        this.stroke
          .moveTo(header.x + header.width, header.y)
          .lineTo(header.x + header.width, header.y + header.height);
      }
    }
    this.stroke.stroke({ width: 1, color: border, alignment: 0.5 });
  }

  // The lanes' titles and owners in their headers; the picked lane's frame
  // and its height handle.
  private drawLaneHeaders(node: StyledNode, resolution: number, selected: number | null): void {
    if (node.type !== "lanes") return;
    const settings = node.lanes ?? parseLanes(null);
    for (const lane of laneBoxes(node, settings)) {
      const { header } = lane;
      const width = Math.max(1, header.width - 24);
      const title = new Text({
        text: lane.lane.title || `Дорожка ${lane.index + 1}`,
        style: new TextStyle({
          fontFamily: FONT_STACKS.sans,
          fontSize: 13,
          fontWeight: "600",
          fill: resolveColor(LANE_COLORS.title, false),
          wordWrap: true,
          wordWrapWidth: width,
          breakWords: true,
        }),
      });
      title.resolution = resolution;
      title.position.set(header.x + 12, header.y + (settings.vertical ? 8 : 12));
      this.decor.addChild(title);
      if (lane.lane.subtitle) {
        const subtitle = new Text({
          text: lane.lane.subtitle,
          style: new TextStyle({
            fontFamily: FONT_STACKS.sans,
            fontSize: 11,
            fill: resolveColor(LANE_COLORS.subtitle, false),
            wordWrap: true,
            wordWrapWidth: width,
            breakWords: true,
          }),
        });
        subtitle.resolution = resolution;
        subtitle.position.set(header.x + 12, title.y + title.height + 2);
        this.decor.addChild(subtitle);
      }
      if (lane.index === selected) {
        const { box } = lane;
        const ring = PORT_SELECTED;
        const g = new Graphics()
          .rect(box.x, box.y, box.width, box.height)
          .stroke({ width: 2, color: ring, alignment: 0.5 });
        if (settings.vertical) {
          g.roundRect(box.x + box.width - 2, box.y + box.height / 2 - 14, 4, 28, 2).fill(ring);
        } else {
          g.roundRect(box.x + header.width / 2 - 14, box.y + box.height - 2, 28, 4, 2).fill(ring);
        }
        this.decor.addChild(g);
      }
    }
  }

  // A zone's tag over its top-left edge: its icon and name.
  private drawZoneTag(node: StyledNode, resolution: number): void {
    if (node.type !== "zone") return;
    const info = ZONE_INFO[(node.zone ?? parseZone(null)).kind];
    const color = resolveColor(info.text, false);
    const text = new Text({
      text: node.text.trim().split("\n")[0] || info.name,
      style: new TextStyle({
        fontFamily: FONT_STACKS.sans,
        fontSize: 11,
        fontWeight: "600",
        fill: color,
      }),
    });
    text.resolution = resolution;
    const x = node.x + 12;
    const y = node.y - 11;
    const width = text.width + 16 + 17;
    const g = new Graphics()
      .roundRect(x, y, width, 20, 5)
      .fill(0xffffff)
      .stroke({ width: 1, color: resolveColor(info.border, false), alignment: 1 });
    const scale = 12 / 24;
    for (const path of parsePath(info.icon)) {
      g.poly(
        path.points.flatMap((p) => [x + 8 + p.x * scale, y + 4 + p.y * scale]),
        path.closed,
      );
    }
    g.stroke({ width: 1.1, color, join: "round", cap: "round" });
    text.position.set(x + 25, y + (20 - text.height) / 2);
    this.decor.addChild(g, text);
  }

  // Locks where a line crosses a zone's boundary: a white pill with a
  // green ring, a padlock and the protocol.
  private drawLocks(
    node: StyledNode,
    resolution: number,
    locks: readonly BoundaryMark[] | null,
  ): void {
    if (node.type !== "line" || !locks?.length) return;
    const green = resolveColor("#2f8f5b", false);
    const dark = resolveColor("#14532d", false);
    for (const lock of locks) {
      const text = new Text({
        text: lock.label,
        style: new TextStyle({
          fontFamily: FONT_STACKS.mono,
          fontSize: 9.5,
          fontWeight: "600",
          fill: dark,
        }),
      });
      text.resolution = resolution;
      const width = text.width + (lock.lock === false ? 12 : 23);
      const x = lock.x - width / 2;
      const y = lock.y - 9;
      const g = new Graphics()
        .roundRect(x, y, width, 18, 9)
        .fill(0xffffff)
        .stroke({ width: 1, color: green, alignment: 1 });
      // The padlock: a body and its shackle.
      if (lock.lock !== false)
        g.roundRect(x + 6.5, y + 8.5, 7, 5, 1)
          .moveTo(x + 8, y + 8.5)
          .lineTo(x + 8, y + 7)
          .arc(x + 10, y + 7, 2, Math.PI, 0)
          .lineTo(x + 12, y + 8.5)
          .stroke({ width: 1.2, color: dark, cap: "round" });
      text.position.set(x + (lock.lock === false ? 6 : 17), y + (18 - text.height) / 2);
      this.decor.addChild(g, text);
    }
  }

  // A callout's box: its kind's tint, a hairline in its accent and a heavy
  // accent edge on the left; a footnote has none.
  private drawCalloutBox(node: StyledNode & ShapeNode): void {
    for (const graphics of [this.shadow, this.fill, this.pattern, this.patternMask, this.stroke]) {
      graphics.clear();
    }
    this.shadow.visible = false;
    this.pattern.mask = null;
    this.patternMask.visible = false;
    this.fill.alpha = 1;
    this.stroke.alpha = 1;
    const settings = node.callout ?? parseCallout(null);
    if (settings.footnote) return;
    const info = CALLOUT_INFO[settings.kind];
    const accent = resolveColor(info.accent, false);
    this.fill
      .roundRect(node.x, node.y, node.width, node.height, 4)
      .fill(resolveColor(info.fill, false))
      .stroke({ width: 1, color: mixRgb(accent, 0xffffff, 0.65), alignment: 1 });
    this.stroke.roundRect(node.x, node.y, 3, node.height, 1.5).fill(accent);
  }

  // The leader from the block to a callout: a thin warm line and a hollow
  // dot on the block's edge.
  private drawLeader(node: StyledNode, leader: { dot: Point; path: Point[] } | null): void {
    if (node.type !== "callout") return;
    this.tieLine.clear();
    if (!leader) return;
    const color = resolveColor("#8a817c", false);
    this.tieLine.poly(flat(leader.path), false).stroke({ width: 1, color, join: "miter" });
    this.tieLine
      .circle(leader.dot.x, leader.dot.y, 3.25)
      .fill(0xffffff)
      .stroke({ width: 1.5, color, alignment: 0.5 });
  }

  // A callout's kind above its words, or a footnote's letter before them.
  private drawCalloutDecor(
    node: StyledNode,
    resolution: number,
    state: { leader: unknown; letter: string | null } | null,
  ): void {
    if (node.type !== "callout") return;
    const settings = node.callout ?? parseCallout(null);
    if (settings.footnote) {
      if (state?.letter) this.footnoteBadge(state.letter, node.x, node.y + 1, resolution);
      return;
    }
    const info = CALLOUT_INFO[settings.kind];
    const title = new Text({
      text: info.name.toUpperCase(),
      style: new TextStyle({
        fontFamily: FONT_STACKS.sans,
        fontSize: 9.5,
        fontWeight: "700",
        fill: resolveColor(info.accent, false),
        letterSpacing: 0.57,
      }),
    });
    title.resolution = resolution;
    title.position.set(node.x + CALLOUT_PADDING.left, node.y + CALLOUT_PADDING.top);
    this.decor.addChild(title);
  }

  // A footnote letter: a small dark square, mono.
  private footnoteBadge(letter: string, x: number, y: number, resolution: number): number {
    const text = new Text({
      text: letter,
      style: new TextStyle({
        fontFamily: FONT_STACKS.mono,
        fontSize: 9.5,
        fontWeight: "700",
        fill: 0xffffff,
      }),
    });
    text.resolution = resolution;
    const width = Math.max(16, text.width + 6);
    const g = new Graphics().roundRect(x, y, width, 16, 3).fill(resolveColor("#28211d", false));
    text.position.set(x + (width - text.width) / 2, y + (16 - text.height) / 2);
    this.decor.addChild(g, text);
    return width;
  }

  // A block's footnote letters in its top-right corner.
  private drawFootnoteLetters(
    node: StyledNode,
    resolution: number,
    letters: readonly string[] | null,
  ): void {
    if (node.type === "line" || !letters?.length) return;
    let right = node.x + node.width - 8;
    for (const letter of [...letters].reverse()) {
      const width = Math.max(16, letter.length * 6 + 6);
      this.footnoteBadge(letter, right - width, node.y + 2, resolution);
      right -= width + 3;
    }
  }

  // A link to another sheet: under a block, a violet tag with an arrow; at a
  // line's end, a pointed tag («на лист» / «из листа» over the sheet's
  // name) out from the end. A gone sheet reads «Лист удалён», dashed red.
  private drawSheetLink(
    node: StyledNode,
    resolution: number,
    link: { label: string; broken: boolean } | null,
  ): void {
    this.sheetLinkBox = null;
    if (!link) return;
    const violet = resolveColor("#6d28d9", false);
    const text = (words: string, size: number, weight: string, fill: number, spacing = 0) => {
      const piece = new Text({
        text: words,
        style: new TextStyle({
          fontFamily: FONT_STACKS.sans,
          fontSize: size,
          fontWeight: weight as "400",
          fill,
          letterSpacing: spacing,
        }),
      });
      piece.resolution = resolution;
      this.decor.addChild(piece);
      return piece;
    };
    if (node.type === "line") {
      if (!node.link) return;
      const path = linePath(node);
      const at = node.link.end === "end" ? (path.at(-1) as Point) : (path[0] as Point);
      const dir = jumpDirection(path, node.link.end);
      const head = text(node.link.end === "end" ? "НА ЛИСТ" : "ИЗ ЛИСТА", 9.5, "700", violet, 0.47);
      const name = text(
        link.broken ? "Лист удалён" : link.label,
        11.5,
        "600",
        resolveColor(link.broken ? "#7f1d1d" : "#28211d", false),
      );
      const tip = 14;
      const width = Math.max(head.width, name.width) + 24 + tip;
      const height = 44;
      // The tag's body from the end outwards, its point at the far side.
      const horizontal = dir.y === 0;
      const box = horizontal
        ? { x: dir.x > 0 ? at.x : at.x - width, y: at.y - height / 2, width, height }
        : { x: at.x - width / 2, y: dir.y > 0 ? at.y : at.y - height, width, height };
      const g = new Graphics();
      const points =
        horizontal && dir.x > 0
          ? [
              { x: box.x, y: box.y },
              { x: box.x + width - tip, y: box.y },
              { x: box.x + width, y: box.y + height / 2 },
              { x: box.x + width - tip, y: box.y + height },
              { x: box.x, y: box.y + height },
            ]
          : horizontal
            ? [
                { x: box.x + tip, y: box.y },
                { x: box.x + width, y: box.y },
                { x: box.x + width, y: box.y + height },
                { x: box.x + tip, y: box.y + height },
                { x: box.x, y: box.y + height / 2 },
              ]
            : [
                { x: box.x, y: box.y },
                { x: box.x + width, y: box.y },
                { x: box.x + width, y: box.y + height },
                { x: box.x, y: box.y + height },
              ];
      g.poly(flat(points))
        .fill(resolveColor(link.broken ? "#fdf3f2" : "#f5f1fd", false))
        .stroke({
          width: 1.3,
          color: link.broken ? resolveColor("#de8a84", false) : violet,
          join: "round",
        });
      this.decor.addChildAt(g, this.decor.children.length - 2);
      const left = box.x + (horizontal && dir.x < 0 ? tip + 10 : 12);
      const top = box.y + (height - head.height - name.height - 1) / 2;
      head.position.set(left, top);
      name.position.set(left, top + head.height + 1);
      this.sheetLinkBox = box;
      return;
    }
    const color = link.broken ? resolveColor("#7f1d1d", false) : resolveColor("#5b21b6", false);
    const words = text(link.broken ? "Лист удалён" : link.label, 10.5, "600", color);
    const width = words.width + 14 + 15;
    const box = { x: node.x, y: node.y + node.height + 6, width, height: 20 };
    const g = new Graphics()
      .roundRect(box.x, box.y, box.width, box.height, 4)
      .fill(resolveColor(link.broken ? "#fdf3f2" : "#ffffff", false))
      .stroke({
        width: 1,
        color: resolveColor(link.broken ? "#de8a84" : "#cfc8f0", false),
        alignment: 1,
      });
    // The arrow (↗).
    const ax = box.x + 7;
    const ay = box.y + 4.5;
    g.moveTo(ax + 1.5, ay + 9.5)
      .lineTo(ax + 9.5, ay + 1.5)
      .moveTo(ax + 3, ay + 1.5)
      .lineTo(ax + 9.5, ay + 1.5)
      .lineTo(ax + 9.5, ay + 8)
      .stroke({ width: 1.6, color, cap: "round", join: "round" });
    this.decor.addChildAt(g, this.decor.children.length - 1);
    words.position.set(box.x + 22, box.y + (20 - words.height) / 2);
    this.sheetLinkBox = box;
  }

  // A step's numbered circle (a pill for «3a»): dark, ringed in white and
  // dark again; at the start of the text's centre.
  private stepMarker(step: string, x: number, y: number, resolution: number): void {
    const text = new Text({
      text: step,
      style: new TextStyle({
        fontFamily: FONT_STACKS.sans,
        fontSize: 11,
        fontWeight: "700",
        fill: 0xffffff,
      }),
    });
    text.resolution = resolution;
    const ink = resolveColor("#28211d", false);
    const width = Math.max(18, text.width + 12);
    const g = new Graphics()
      .roundRect(x - width / 2 - 3, y - 12, width + 6, 24, 12)
      .fill(ink)
      .roundRect(x - width / 2 - 2, y - 11, width + 4, 22, 11)
      .fill(0xffffff)
      .roundRect(x - width / 2, y - 9, width, 18, 9)
      .fill(ink);
    text.anchor.set(0.5);
    text.position.set(x, y);
    this.decor.addChild(g, text);
  }

  // A line's step in the middle of it (a quarter along when its label is
  // there); a block's at its top-left corner.
  private drawStepMarker(node: StyledNode, resolution: number): void {
    if (!node.step) return;
    if (node.type === "line") {
      const path = linePath(node);
      const labelled = node.text.trim() !== "" && Math.abs((node.labelT ?? 0.5) - 0.5) < 0.2;
      const { point } = pointAlongPath(path, labelled ? 0.22 : 0.5);
      this.stepMarker(node.step, point.x, point.y, resolution);
    } else {
      this.stepMarker(node.step, node.x, node.y, resolution);
    }
  }

  // «Описание шагов»: the frame's steps in order, each with its words.
  private drawStepsList(
    node: StyledNode,
    resolution: number,
    rows: readonly StepRow[] | null,
  ): void {
    if (node.type !== "steps" || !rows) return;
    const ink = resolveColor("#28211d", false);
    const muted = resolveColor("#706762", false);
    const title = new Text({
      text: "ОПИСАНИЕ ШАГОВ",
      style: new TextStyle({
        fontFamily: FONT_STACKS.sans,
        fontSize: 10,
        fontWeight: "700",
        fill: muted,
        letterSpacing: 0.6,
      }),
    });
    title.resolution = resolution;
    title.position.set(node.x, node.y);
    this.decor.addChild(title);
    let y = node.y + title.height + 7;
    for (const row of rows) {
      const words = new Text({
        text: row.text || "Опишите шаг в панели свойств",
        style: new TextStyle({
          fontFamily: FONT_STACKS.sans,
          fontSize: 12.5,
          fill: row.text ? ink : resolveColor("#a8a09b", false),
          lineHeight: 12.5 * 1.45,
          wordWrap: true,
          wordWrapWidth: Math.max(40, node.width - 31),
        }),
      });
      words.resolution = resolution;
      words.position.set(node.x + 31, y);
      this.decor.addChild(words);
      this.stepMarker(row.step, node.x + 11, y + 9, resolution);
      y += Math.max(22, words.height) + 7;
    }
    if (rows.length === 0) {
      const empty = new Text({
        text: "Номера шагов ставятся на линиях и блоках",
        style: new TextStyle({ fontFamily: FONT_STACKS.sans, fontSize: 12, fill: muted }),
      });
      empty.resolution = resolution;
      empty.position.set(node.x, y);
      this.decor.addChild(empty);
      y += empty.height + 7;
    }
    this.legendSize = { width: node.width, height: Math.ceil(y - 7 - node.y) };
  }

  // A frame as a sheet: the band of its print margins tinted (under its
  // content, while its bounds are shown), its stamp and its legend in their
  // corners (over its content: `overlay`), inside the margins.
  private drawSheet(node: StyledNode, resolution: number, sheet: SheetDraw | null): void {
    this.sheetTint.clear();
    for (const child of this.overlay.removeChildren()) child.destroy();
    this.sheetBoxes = [];
    if (node.type !== "frame" || !sheet) return;
    const { inset } = sheet;
    if (sheet.tint && inset > 0 && node.width > 2 * inset && node.height > 2 * inset) {
      this.sheetTint
        .roundRect(node.x, node.y, node.width, node.height, FRAME_RADIUS)
        .fill(SHEET_MARGIN_TINT)
        .rect(node.x + inset, node.y + inset, node.width - 2 * inset, node.height - 2 * inset)
        .cut();
    }
    const stamp = sheet.stamp && new Container();
    const legend = sheet.legend && new Container();
    const stampWidth = sheet.stamp?.line ? Math.max(0, node.width - 2 * inset) : STAMP_WIDTH;
    const stampSize =
      stamp && sheet.stamp
        ? drawStampTable(stamp, stampWidth, resolution, sheet.stamp, {
            // The sides on the sheet's edge are closed by it.
            left: !(inset === 0 && sheet.stamp.corner === "left"),
            right: !(inset === 0 && sheet.stamp.corner === "right"),
            bottom: inset > 0,
          })
        : null;
    const legendSize =
      legend && sheet.legend
        ? drawLegendSheet(legend, resolution, sheet.legend.rows, sheet.legend.brief)
        : null;
    const boxes = sheetDecorBoxes(
      node,
      inset,
      sheet.stamp && stampSize
        ? { corner: sheet.stamp.corner, line: sheet.stamp.line, ...stampSize }
        : null,
      sheet.legend && legendSize ? { corner: sheet.legend.corner, ...legendSize } : null,
    );
    for (const [view, box] of [
      [stamp, boxes.stamp],
      [legend, boxes.legend],
    ] as const) {
      if (!view || !box) continue;
      view.position.set(box.x, box.y);
      this.overlay.addChild(view);
      this.sheetBoxes.push(box);
    }
  }

  // A block's replica counter (a dark pill at its top-right corner) and its
  // badges along the top edge, right-aligned (left of the counter).
  private drawMeta(node: StyledNode, resolution: number): void {
    if (node.type === "line" || (!node.replicas && !node.badges)) return;
    const chip = (
      words: string,
      tone: BadgeTone,
      at: { right: number; y: number },
      options: { mono?: boolean; pill?: boolean; dot?: string } = {},
    ) => {
      const text = new Text({
        text: words,
        style: new TextStyle({
          fontFamily: options.mono ? FONT_STACKS.mono : FONT_STACKS.sans,
          fontSize: options.mono ? 10.5 : 10,
          fontWeight: options.mono ? "700" : "600",
          fill: resolveColor(tone.text, false),
        }),
      });
      text.resolution = resolution;
      const dot = options.dot ? 10 : 0;
      const width = text.width + 12 + dot;
      const height = 18;
      const x = at.right - width;
      const g = new Graphics();
      if (tone.ring) {
        g.roundRect(x - 2.5, at.y - 2.5, width + 5, height + 5, options.pill ? 11.5 : 6.5).fill(
          resolveColor(tone.ring, false),
        );
      }
      g.roundRect(x - 1.5, at.y - 1.5, width + 3, height + 3, options.pill ? 10.5 : 5.5).fill(
        0xffffff,
      );
      g.roundRect(x, at.y, width, height, options.pill ? 9 : 4).fill(
        resolveColor(tone.fill, false),
      );
      if (options.dot) g.circle(x + 9, at.y + height / 2, 3).fill(resolveColor(options.dot, false));
      text.position.set(x + 6 + dot, at.y + (height - text.height) / 2);
      this.decor.addChild(g, text);
      return x;
    };
    let right = node.x + node.width + 6;
    if (node.replicas) {
      // The counter sits over the top-right corner, its right end 8px out.
      const left = chip(
        replicaLabel(node.replicas),
        VERSION_TONE,
        { right: node.x + node.width + 8, y: node.y - 9 },
        {
          mono: true,
          pill: true,
        },
      );
      right = left - 4;
    }
    const badges = node.badges;
    if (!badges) return;
    const y = node.y - 10;
    if (badges.owner) {
      const initials = badges.owner.name
        .split(/\s+/)
        .map((word) => word[0] ?? "")
        .join("")
        .slice(0, 2)
        .toUpperCase();
      const r = 11;
      const cx = right - r;
      const g = new Graphics()
        .circle(cx, y + 9, r + 2.5)
        .fill(resolveColor("#7fa0da", false))
        .circle(cx, y + 9, r + 1.5)
        .fill(0xffffff)
        .circle(cx, y + 9, r)
        .fill(resolveColor("#e6eefb", false));
      const text = new Text({
        text: initials,
        style: new TextStyle({
          fontFamily: FONT_STACKS.sans,
          fontSize: 10,
          fontWeight: "700",
          fill: resolveColor("#1e3a6e", false),
        }),
      });
      text.resolution = resolution;
      text.anchor.set(0.5);
      text.position.set(cx, y + 9);
      this.decor.addChild(g, text);
      right = cx - r - 5;
    }
    if (badges.critical) {
      right = chip("Критичный", CRITICAL_TONE, { right, y }, { dot: "#c2410c" }) - 3;
    }
    if (badges.env) right = chip(badges.env, envTone(badges.env), { right, y }) - 3;
    if (badges.version) chip(badges.version, VERSION_TONE, { right, y });
  }

  // A block's ports: a small dot on its outline — white ringed in the
  // block's border tone when free, filled when a line uses it, violet with a
  // halo when selected —; a free one has a mono chip just outside («:5432
  // SQL»), a used one's number is on its line (drawPortTags).
  private drawPorts(
    node: StyledNode,
    resolution: number,
    state: { used: readonly string[]; selected: string | null } | null,
  ): void {
    this.portBoxes = [];
    if (node.type === "line" || !node.ports?.length) return;
    const used = new Set(state?.used ?? []);
    const tone =
      node.style.strokeStyle === "none"
        ? resolveColor("#57504b", false)
        : resolveColor(node.style.strokeColor, false);
    const dots = new Graphics();
    const chips = new Graphics();
    this.decor.addChild(chips, dots);
    for (const port of node.ports) {
      const at = sidePoint(node, port.side, port.t);
      const selected = state?.selected === port.id;
      const taken = used.has(port.id);
      const color = selected ? PORT_SELECTED : tone;
      if (selected) dots.circle(at.x, at.y, 8).fill({ color: PORT_SELECTED, alpha: 0.18 });
      dots
        .circle(at.x, at.y, PORT_RADIUS)
        .fill(taken || selected ? color : 0xffffff)
        .stroke({ width: 1.5, color, alignment: 0.5 });
      this.portBoxes.push({
        id: port.id,
        box: { x: at.x - PORT_HIT / 2, y: at.y - PORT_HIT / 2, width: PORT_HIT, height: PORT_HIT },
      });
      if (taken) continue;
      const words = portLabel(port, false);
      if (!words) continue;
      const text = portText(words, resolution);
      const box = portChipBox(
        at,
        port.side,
        { width: text.width + 10, height: 18 },
        PORT_RADIUS + 5,
      );
      chips
        .roundRect(box.x, box.y, box.width, box.height, 4)
        .fill(0xffffff)
        .stroke({ width: 1, color: LEGEND_BORDER, alignment: 1 });
      text.position.set(box.x + 5, box.y + (box.height - text.height) / 2);
      this.decor.addChild(text);
    }
  }

  // A line on block ports: each such port's number on the line, centred on
  // it just out from the block (block-ports.ts `portTagPlace`), on a small
  // white patch like a label's.
  private drawPortTags(
    node: StyledNode,
    resolution: number,
    tags: { start?: string; end?: string } | null,
  ): void {
    if (node.type !== "line" || !tags) return;
    const path = linePath(node);
    const patches = new Graphics();
    this.decor.addChild(patches);
    for (const end of ["start", "end"] as const) {
      const words = tags[end];
      if (!words) continue;
      const text = portText(words, resolution);
      const width = text.width + 8;
      const height = 16;
      const at = portTagPlace(path, end, portTagDistance(path, end, { width, height }));
      const box = { x: at.x - width / 2, y: at.y - height / 2, width, height };
      patches
        .roundRect(box.x, box.y, width, height, LABEL_PATCH_RADIUS)
        .fill(0xffffff)
        .stroke({ width: 1, color: LABEL_PATCH_BORDER, alignment: 1 });
      text.position.set(box.x + 4, box.y + (height - text.height) / 2);
      this.decor.addChild(text);
    }
  }

  // What is actually drawn (world): strokes with their width, arrowheads,
  // labels, the shadow with its blur; hidden and empty parts left out.
  // The sheet's stamp and legend (world), drawn over the frame's content.
  overlayBounds(): Box | null {
    const [first, ...rest] = this.sheetBoxes;
    if (!first) return null;
    return rest.reduce((all, box) => {
      const x = Math.min(all.x, box.x);
      const y = Math.min(all.y, box.y);
      return {
        x,
        y,
        width: Math.max(all.x + all.width, box.x + box.width) - x,
        height: Math.max(all.y + all.height, box.y + box.height) - y,
      };
    }, first);
  }

  contentBounds(): Box | null {
    let box: Box | null = null;
    for (const child of this.root.children) {
      if (!child.visible) continue;
      const b = child.getBounds();
      if (b.width <= 0 && b.height <= 0) continue;
      const blur =
        child === this.shadow && this.shadow.filters.length > 0 ? 2 * this.shadowBlur : 0;
      const part = {
        x: b.x - blur,
        y: b.y - blur,
        width: b.width + 2 * blur,
        height: b.height + 2 * blur,
      };
      box = box
        ? {
            x: Math.min(box.x, part.x),
            y: Math.min(box.y, part.y),
            width: Math.max(box.x + box.width, part.x + part.width) - Math.min(box.x, part.x),
            height: Math.max(box.y + box.height, part.y + part.height) - Math.min(box.y, part.y),
          }
        : part;
    }
    return box;
  }

  destroy(): void {
    // `context`: each Graphics' own drawing goes too (with options Pixi
    // keeps it otherwise, and the renderer holds on to it and its buffers).
    // Textures stay: icons and gradients are shared.
    this.root.destroy({ children: true, context: true });
    this.overlay.destroy({ children: true, context: true });
    this.blur?.destroy();
    gradients.release([...this.shapeGradients, ...this.decorGradients]);
    this.shapeGradients = [];
    this.decorGradients = [];
  }
}

// A stamp at (0, 0), `width` wide: the full table (heavy rules along its
// top and the sides not on the sheet's edge — the edges close it —,
// hairlines between the cells, small-caps labels over the values, the
// status as a chip) or one line under a heavy rule. Returns its size.
function drawStampTable(
  target: Container,
  width: number,
  resolution: number,
  values: StampValues & { line: boolean },
  rules: { left: boolean; right: boolean; bottom: boolean },
): { width: number; height: number } {
  const ink = resolveColor("#28211d", false);
  const muted = resolveColor("#706762", false);
  const lines = new Graphics();
  const paper = new Graphics();
  target.addChild(paper, lines);
  const text = (words: string, size: number, weight: string, fill: number, upper = false) => {
    const piece = new Text({
      text: upper ? words.toUpperCase() : words,
      style: new TextStyle({
        fontFamily: FONT_STACKS.sans,
        fontSize: size,
        fontWeight: weight as "400",
        fill,
        letterSpacing: upper ? size * 0.05 : 0,
      }),
    });
    piece.resolution = resolution;
    target.addChild(piece);
    return piece;
  };
  const chip = (status: StampStatus, x: number, y: number, dot: boolean) => {
    const info = STAMP_STATUS_INFO[status];
    const words = text(info.name, 11, "600", resolveColor(info.text, false));
    const chipWidth = words.width + 12 + (dot ? 11 : 0);
    lines.roundRect(x, y, chipWidth, 18, 4).fill(resolveColor(info.fill, false));
    if (dot) lines.circle(x + 9, y + 9, 3).fill(resolveColor(info.dot, false));
    words.position.set(x + 6 + (dot ? 11 : 0), y + (18 - words.height) / 2);
    return chipWidth;
  };
  const sheet = values.sheet ? `${values.sheet.n} из ${values.sheet.of}` : "";
  if (values.line) {
    const height = 30;
    let x = 12;
    const mid = height / 2;
    const put = (piece: Text) => {
      piece.position.set(x, mid - piece.height / 2);
      x += piece.width + 14;
    };
    put(text(values.title, 11.5, "700", ink));
    const sub = [values.project, values.version && `v${values.version}`]
      .filter(Boolean)
      .join(" · ");
    if (sub) put(text(sub, 11.5, "400", muted));
    if (values.status) x += chip(values.status, x, mid - 9, false) + 14;
    const tail = [values.date, values.sheet && `лист ${values.sheet.n}/${values.sheet.of}`]
      .filter(Boolean)
      .join(" · ");
    const right = tail ? text(tail, 11.5, "400", muted) : null;
    const full = Math.max(width, x + (right ? right.width + 12 : 0));
    right?.position.set(full - 12 - right.width, mid - right.height / 2);
    paper.rect(0, 0, full, height).fill(0xffffff);
    lines.moveTo(0, 0).lineTo(full, 0).stroke({ width: 1.5, color: ink });
    return { width: full, height };
  }
  const col = width / 3;
  // A cell: the value under its small-caps label; returns the value's height.
  type Cell = { label: string; span: number; value(x: number, top: number): number };
  const plain = (words: string) => (x: number, top: number) => {
    const value = text(words || "—", 12, "500", words ? ink : resolveColor("#a8a09b", false));
    value.position.set(x + 10, top);
    return value.height;
  };
  const rows: Cell[][] = [
    [
      {
        label: "Схема",
        span: 3,
        value: (x, top) => {
          const value = text(values.title || "—", 15, "600", ink);
          value.style.wordWrap = true;
          value.style.wordWrapWidth = width - 20;
          value.position.set(x + 10, top);
          return value.height;
        },
      },
    ],
    [
      { label: "Проект", span: 2, value: plain(values.project) },
      { label: "Версия", span: 1, value: plain(values.version) },
    ],
    [
      {
        label: "Статус",
        span: 2,
        value: (x, top) => {
          if (!values.status) return plain("")(x, top);
          chip(values.status, x + 10, top + 1, true);
          return 19;
        },
      },
      { label: "Дата", span: 1, value: plain(values.date) },
    ],
    [
      { label: "Автор", span: 1, value: plain(values.author) },
      { label: "Согласовал", span: 1, value: plain(values.approver) },
      { label: "Лист", span: 1, value: plain(sheet) },
    ],
  ];
  let y = 0;
  const hairlines = new Graphics();
  target.addChildAt(hairlines, 1);
  for (const row of rows) {
    let x = 0;
    let height = 0;
    for (const item of row) {
      const head = text(item.label, 9.5, "400", muted, true);
      head.position.set(x + 10, y + 6);
      const valueTop = y + 6 + head.height + 2;
      height = Math.max(height, valueTop - y + item.value(x, valueTop) + 6);
      x += col * item.span;
    }
    // Hairlines: under the row (not the last, whose rule is the sheet's or
    // a heavy one), and between its cells.
    if (row !== rows.at(-1)) hairlines.moveTo(0, y + height).lineTo(width, y + height);
    let cx = 0;
    for (const item of row.slice(0, -1)) {
      cx += col * item.span;
      hairlines.moveTo(cx, y).lineTo(cx, y + height);
    }
    y += height;
  }
  hairlines.stroke({ width: 1, color: LEGEND_BORDER });
  paper.rect(0, 0, width, y).fill(0xffffff);
  lines.moveTo(0, 0).lineTo(width, 0);
  if (rules.left) lines.moveTo(0, 0).lineTo(0, y);
  if (rules.right) lines.moveTo(width, 0).lineTo(width, y);
  if (rules.bottom) lines.moveTo(0, y).lineTo(width, y);
  lines.stroke({ width: 1.5, color: ink });
  return { width, height: Math.ceil(y) };
}

// A legend at (0, 0): a white sheet with a hairline, «Условные
// обозначения», then each section — its name in small caps, then its rows:
// a colour, port or line sample and the words —, side by side; «Краткая»
// (`brief`): the rows in one compact column, no section names. Returns its
// size.
function drawLegendSheet(
  target: Container,
  resolution: number,
  rows: readonly LegendRow[],
  brief: boolean,
): { width: number; height: number } {
  const ink = resolveColor("#28211d", false);
  const muted = resolveColor("#706762", false);
  const paper = new Graphics();
  const samples = new Graphics();
  target.addChild(paper, samples);
  const text = (words: string, size: number, weight: string, fill: number, spacing = 0) => {
    const piece = new Text({
      text: words,
      style: new TextStyle({
        fontFamily: FONT_STACKS.sans,
        fontSize: size,
        fontWeight: weight as "400",
        fill,
        letterSpacing: spacing,
      }),
    });
    piece.resolution = resolution;
    target.addChild(piece);
    return piece;
  };
  const [padY, padX] = brief ? [10, 12] : [12, 16];
  const rowGap = brief ? 3 : 6;
  const title = text(LEGEND_TITLE, brief ? 11.5 : 12, "600", ink);
  title.position.set(padX, padY);
  let width = title.width;
  const top = padY + title.height + (brief ? 6 : 10);
  const sections = LEGEND_SECTIONS.map((section) => ({
    section,
    rows: rows.filter((row) => row.section === section.id),
  })).filter((group) => group.rows.length > 0);
  let x = padX;
  let y = top;
  let bottom = top;
  for (const group of sections) {
    let rowY = y;
    let column = 0;
    if (!brief) {
      const head = text(group.section.name.toUpperCase(), 10, "700", muted, 0.6);
      head.position.set(x, y);
      rowY = y + head.height + 6;
      column = head.width;
    }
    for (const row of group.rows) {
      const words = text(row.label, brief ? 11 : 11.5, "400", ink);
      const lineHeight = Math.max(brief ? 14 : 15, words.height);
      const sampleWidth = row.swatch.kind === "line" ? (brief ? 32 : 40) : 18;
      if (row.swatch.kind === "port") {
        samples
          .circle(x + 9, rowY + lineHeight / 2, PORT_RADIUS)
          .fill(resolveColor("#57504b", false));
      } else if (row.swatch.kind === "box") {
        samples
          .roundRect(x, rowY + (lineHeight - 12) / 2, 18, 12, row.swatch.radius)
          .fill(resolveColor(row.swatch.fill, false))
          .stroke({ width: 1, color: resolveColor(row.swatch.stroke, false), alignment: 1 });
      } else {
        const style = { ...DEFAULT_STYLE, ...LINE_KIND_INFO[row.swatch.line].style, radius: 0 };
        const midY = rowY + lineHeight / 2;
        drawLine(
          samples,
          {
            points: [
              { x: x + 4, y: midY },
              { x: x + sampleWidth - 4, y: midY },
            ],
            closed: false,
          },
          style,
          resolveColor("#57504b", false),
          [],
        );
      }
      words.position.set(x + sampleWidth + 8, rowY + (lineHeight - words.height) / 2);
      column = Math.max(column, sampleWidth + 8 + words.width);
      rowY += lineHeight + rowGap;
    }
    rowY -= rowGap;
    if (brief) {
      width = Math.max(width, column);
      y = rowY + rowGap;
      bottom = rowY;
    } else {
      x += column + 28;
      bottom = Math.max(bottom, rowY);
    }
  }
  if (!brief && sections.length > 0) width = Math.max(width, x - 28 - padX);
  const size = {
    width: Math.ceil(width + 2 * padX),
    height: Math.ceil((sections.length > 0 ? bottom : top - 10) + padY),
  };
  paper
    .rect(0, 0, size.width, size.height)
    .fill(0xffffff)
    .stroke({ width: 1, color: LEGEND_BORDER, alignment: 1 });
  return size;
}

// A port's words («:5432 SQL»): mono, in ink.
function portText(words: string, resolution: number): Text {
  const text = new Text({
    text: words,
    style: new TextStyle({
      fontFamily: FONT_STACKS.mono,
      fontSize: 10.5,
      fontWeight: "500",
      fill: resolveColor("#28211d", false),
    }),
  });
  text.resolution = resolution;
  return text;
}

function strokeOutline(g: Graphics, outline: Outline, style: NodeStyle, color: number): void {
  const width = style.strokeWidth;
  if (style.strokeStyle === "none") {
    return;
  }
  if (style.strokeStyle === "double") {
    // Two thin rails a little apart (replication).
    const gap = Math.max(1.6, width * 1.1);
    for (const side of [1, -1]) {
      g.poly(flat(offsetPolyline(outline.points, side * gap, outline.closed)), outline.closed);
    }
    g.stroke({ width: Math.max(0.9, width * 0.75), color, join: "miter", cap: "butt" });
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

function drawLine(
  g: Graphics,
  outline: Outline,
  style: NodeStyle,
  color: number,
  gaps: readonly Gap[],
): void {
  const path = outline.points;
  const start = path[0] as Point;
  const end = path.at(-1) as Point;
  // A line always has a visible stroke ("none" only applies to shapes).
  const lineStyle: NodeStyle =
    style.strokeStyle === "none" ? { ...style, strokeStyle: "solid" } : style;
  // Arrowheads follow the end segments, not the start–end chord.
  const startHead = arrowHead(style.startArrow, start, path[1] as Point, style.strokeWidth);
  const endHead = arrowHead(style.endArrow, end, path.at(-2) as Point, style.strokeWidth);
  const trimmed = insetPath(path, startHead.inset, endHead.inset);
  // A curve's samples are not rounded.
  const drawn = style.routing === "curved" ? trimmed : roundedPolyline(trimmed, style.radius);
  if (lineStyle.strokeStyle === "solid") {
    // Under crossing lines a solid line fades to a faint trace and back.
    for (const piece of cutPath(drawn, gaps)) {
      strokeOutline(g, { points: piece, closed: false }, lineStyle, color);
    }
    // Each fade is drawn as 1px steps of interpolated opacity rather than a
    // gradient: no texture per crossing to create and free on every redraw.
    for (const piece of fadeRuns(drawn, gaps, JUMP_MIN_ALPHA)) {
      const length = Math.hypot(piece.to.x - piece.from.x, piece.to.y - piece.from.y);
      const steps =
        Math.abs(piece.alphaTo - piece.alphaFrom) < 0.01 ? 1 : Math.max(1, Math.ceil(length));
      for (let k = 0; k < steps; k++) {
        const a = k / steps;
        const b = (k + 1) / steps;
        g.moveTo(
          piece.from.x + (piece.to.x - piece.from.x) * a,
          piece.from.y + (piece.to.y - piece.from.y) * a,
        )
          .lineTo(
            piece.from.x + (piece.to.x - piece.from.x) * b,
            piece.from.y + (piece.to.y - piece.from.y) * b,
          )
          .stroke({
            width: lineStyle.strokeWidth,
            color,
            alpha: piece.alphaFrom + (piece.alphaTo - piece.alphaFrom) * ((a + b) / 2),
            cap: "butt", // pieces abut
          });
      }
    }
  } else {
    // Dashes and dots fade badly: a plain gap; each piece is stroked on its
    // own (dashes restart).
    const plain = gaps.map(({ point, clear }) => ({
      point,
      half: clear - JUMP_CLEAR + JUMP_GAP,
    }));
    for (const piece of cutPath(drawn, plain)) {
      strokeOutline(g, { points: piece, closed: false }, lineStyle, color);
    }
  }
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
