// Callouts (pure, the design's sheet 13): a comment that is printed — a dot
// on a block, a leader line and the words in a box with a coloured edge — of
// four kinds: a note, a warning, a risk, an open question (the last one stays
// out of print unless asked). When the schema is dense a callout becomes a
// footnote: a letter on the block and «a  words» where the footnote lies,
// usually at the foot of the sheet. A callout moves and goes with its block.
import type { Box, Point, Side } from "./geometry";
import type { NodeStyle } from "./style";

export const CALLOUT_KINDS = ["note", "warning", "risk", "question"] as const;
export type CalloutKind = (typeof CALLOUT_KINDS)[number];

export const CALLOUT_INFO: Record<
  CalloutKind,
  { name: string; accent: string; fill: string; text: string }
> = {
  note: { name: "Примечание", accent: "#57504b", fill: "#f7f5f4", text: "#28211d" },
  warning: { name: "Внимание", accent: "#c2410c", fill: "#fff6ee", text: "#7c3a0e" },
  risk: { name: "Риск", accent: "#b91c1c", fill: "#fdf2f2", text: "#7f1d1d" },
  question: { name: "Открытый вопрос", accent: "#6d28d9", fill: "#f5f1fd", text: "#4c1d95" },
};

export interface CalloutSettings {
  kind: CalloutKind;
  // The block it is about (its dot sits on the block's edge nearest the box).
  target?: string;
  // A footnote: a letter on the block instead of a leader line.
  footnote?: true;
  // Printed / left out of print against the kind's default (a question is
  // left out, the others printed).
  print?: boolean;
}

export const CALLOUT_PADDING = { top: 7, right: 10, bottom: 8, left: 13 };
// The kind's name above the words.
export const CALLOUT_TITLE = 15;
export const CALLOUT_FONT = 11.5;
export const CALLOUT_LINE_HEIGHT = 1.4;

export function parseCallout(value: unknown): CalloutSettings {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return {
    kind: (CALLOUT_KINDS as readonly unknown[]).includes(raw.kind)
      ? (raw.kind as CalloutKind)
      : "note",
    ...(typeof raw.target === "string" &&
      raw.target.length > 0 &&
      raw.target.length <= 100 && { target: raw.target }),
    ...(raw.footnote === true && { footnote: true as const }),
    ...(typeof raw.print === "boolean" && { print: raw.print }),
  };
}

export function calloutPrinted(settings: CalloutSettings): boolean {
  return settings.print ?? settings.kind !== "question";
}

// The words' style: the kind's colour, small, left and top.
export function calloutStyle(settings: CalloutSettings): Partial<NodeStyle> {
  return {
    fillColor: CALLOUT_INFO[settings.kind].fill,
    fillStyle: "solid",
    strokeStyle: "none",
    textColor: CALLOUT_INFO[settings.kind].text,
    fontFamily: "sans",
    fontSize: CALLOUT_FONT,
    lineHeight: CALLOUT_LINE_HEIGHT,
    paragraphSpacing: 0,
    textAlign: "left",
    verticalAlign: "top",
    bold: false,
    italic: false,
    underline: false,
    shadow: false,
  };
}

// Where the words go: inside the padding, under the kind's name; a footnote
// leaves room for its letter instead.
export function calloutTextBox(box: Box, settings: CalloutSettings): Box {
  if (settings.footnote) {
    return { x: box.x + 24, y: box.y, width: Math.max(1, box.width - 24), height: box.height };
  }
  const { top, right, bottom, left } = CALLOUT_PADDING;
  return {
    x: box.x + left,
    y: box.y + top + CALLOUT_TITLE,
    width: Math.max(1, box.width - left - right),
    height: Math.max(1, box.height - top - bottom - CALLOUT_TITLE),
  };
}

// The height a callout needs for words `textHeight` high.
export function calloutHeight(settings: CalloutSettings, textHeight: number): number {
  if (settings.footnote) return Math.max(18, Math.ceil(textHeight));
  const { top, bottom } = CALLOUT_PADDING;
  return Math.max(40, Math.ceil(top + CALLOUT_TITLE + textHeight + bottom));
}

// The leader: from the dot on the block's edge facing the box, out, across
// and in to the box's near side at its title (the design's elbow).
export function leaderPath(
  target: Box,
  box: Box,
  edgePoint: (side: Side) => Point,
): { dot: Point; path: Point[] } {
  const tc = { x: target.x + target.width / 2, y: target.y + target.height / 2 };
  const right = box.x >= target.x + target.width;
  const left = box.x + box.width <= target.x;
  if (right || left) {
    const side: Side = right ? "right" : "left";
    const dot = edgePoint(side);
    const endX = right ? box.x : box.x + box.width;
    const endY = Math.min(box.y + box.height - 8, Math.max(box.y + 8, box.y + 26));
    const midX = (dot.x + endX) / 2;
    return {
      dot,
      path: [dot, { x: midX, y: dot.y }, { x: midX, y: endY }, { x: endX, y: endY }],
    };
  }
  const below = box.y >= tc.y;
  const side: Side = below ? "bottom" : "top";
  const dot = edgePoint(side);
  const endY = below ? box.y : box.y + box.height;
  const endX = Math.min(box.x + box.width - 8, Math.max(box.x + 8, dot.x));
  const midY = (dot.y + endY) / 2;
  return { dot, path: [dot, { x: dot.x, y: midY }, { x: endX, y: midY }, { x: endX, y: endY }] };
}

// Footnote letters: a, b, … z, aa, ab…
export function footnoteLetter(index: number): string {
  const letters = "abcdefghijklmnopqrstuvwxyz";
  return index < 26
    ? (letters[index] as string)
    : `${letters[Math.floor(index / 26) - 1]}${letters[index % 26]}`;
}
