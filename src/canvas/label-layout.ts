// Where a label's words sit, for the canvas and for the field that edits
// them alike: the canvas draws the words (render.ts, render-mindmap.ts, the
// editor's frame names), and while they are edited a DOM field over them
// takes their place (editor.ts positionTextarea, MindEditInput.tsx). Both
// place the words with these, so starting or ending editing moves nothing.
// Pure math; text is measured by the caller (Pixi on the canvas).

import type { Box, Point } from "./geometry";
import { type LaidMindNode, type MindLevel, mindSubtitle } from "./mindmap";
import { LINE_LABEL_PADDING } from "./text";

// How both set the words (CSS text-rendering, a canvas' textRendering):
// unhinted, glyph advances keep their fractions at any size (render.ts
// unhintCanvasText).
export const TEXT_RENDERING = "geometricPrecision";

// --- line labels ---

// The patch under a line's label (so the line does not strike through it):
// the words' block (`origin`, `width` × `height`, world px) with the leading
// above the first and below the last line, and the room the font box keeps
// for ascenders/descenders most labels do not use, trimmed, so the padding
// looks the same on all four sides.
export function lineLabelPatch(
  origin: Point,
  width: number,
  height: number,
  fontSize: number,
  lineHeight: number,
): Box {
  const pad = LINE_LABEL_PADDING;
  const leading = (fontSize * (lineHeight - 1)) / 2 + fontSize * 0.12;
  return {
    x: origin.x - pad,
    y: origin.y + leading - pad,
    width: width + 2 * pad,
    height: height - 2 * leading + 2 * pad,
  };
}

// --- frame names ---

// Names above top-level frames (screen px: they keep their size at any zoom).
export const FRAME_LABEL_SIZE = 12;
export const FRAME_LABEL_GAP = 4;

export interface FrameLabelPlace {
  // The words' top-left (screen px).
  x: number;
  y: number;
  // The room the words have (they are cut with an ellipsis to it): the
  // frame's width on screen.
  room: number;
}

// A frame's name over its top-left `corner` (screen px), for a frame `width`
// screen px wide and words `textHeight` tall: from the frame's left edge,
// `FRAME_LABEL_GAP` above it.
export function frameLabelPlace(corner: Point, width: number, textHeight: number): FrameLabelPlace {
  return { x: corner.x, y: corner.y - textHeight - FRAME_LABEL_GAP, room: width };
}

// Room for the caret after a frame's name being renamed (screen px).
export const FRAME_NAME_CARET = 4;

// The field renaming a frame (screen px wide): as wide as its words
// (`textWidth`) with room for the caret after them, but no wider than the
// room the drawn name has, so it never reaches the next frame's name — longer
// words scroll in it (the drawn name is cut with an ellipsis there instead).
export function frameNameFieldWidth(place: FrameLabelPlace, textWidth: number): number {
  const room = Math.max(Math.floor(place.room), FRAME_NAME_CARET);
  return Math.min(Math.ceil(textWidth) + FRAME_NAME_CARET, room);
}

// --- mind map nodes ---

// The words of a mind map node by level (world px): white on the dark
// centre, dark on the pills, then words on a line, lighter as they go.
export const MIND_TEXT: Record<
  MindLevel,
  { size: number; weight: "400" | "500" | "600"; color: string }
> = {
  center: { size: 17, weight: "600", color: "#ffffff" },
  pill: { size: 13, weight: "600", color: "#28211d" },
  line: { size: 12.5, weight: "500", color: "#28211d" },
  small: { size: 11.5, weight: "400", color: "#3b3430" },
};

// The centre's subtitle under its words: its size and colour, the line's
// height and its gap from the words.
export const MIND_SUBTITLE = { size: 10.5, weight: "500", color: "#d8d0cb", height: 14, gap: 1 };

// The gap between a node's words and the marks after them, and the words'
// inset from the end of their line (words on a line).
const MARKS_GAP = 6;
const LINE_INSET = 5;
// Words on a line sit this much above its middle (the line is their underline).
const LINE_LIFT = 4;

export interface MindTextPlace {
  // The words' top-left (world px).
  x: number;
  y: number;
  // How they grow as they change: from the left (right side's words on a
  // line), from the right (left side's: they end at the branch) or both ways
  // (centred in a pill or the centre), and the x that stays put meanwhile —
  // their left edge, right edge or middle.
  align: "left" | "right" | "center";
  anchor: number;
}

// Where a laid-out node's words go: centred with their marks in a pill or
// the centre, from the left on a line — ending at the branch on the left side.
// A centre with a subtitle (`mindSubtitle`) lifts its words to make room
// for it under them.
export function mindTextPlace(
  laid: Pick<LaidMindNode, "box" | "level" | "side"> & Partial<Pick<LaidMindNode, "node">>,
  textWidth: number,
  textHeight: number,
  marksWidth: number,
): MindTextPlace {
  const { box, level } = laid;
  const marks = marksWidth > 0 ? MARKS_GAP + marksWidth : 0;
  if (level === "center" || level === "pill") {
    const anchor = box.x + (box.width - marks) / 2;
    const subtitle =
      level === "center" && laid.node && mindSubtitle(laid.node, 0)
        ? MIND_SUBTITLE.gap + MIND_SUBTITLE.height
        : 0;
    return {
      x: anchor - textWidth / 2,
      y: box.y + (box.height - textHeight - subtitle) / 2,
      align: "center",
      anchor,
    };
  }
  const y = box.y + (box.height - LINE_LIFT - textHeight) / 2;
  if (laid.side < 0) {
    const anchor = box.x + box.width - LINE_INSET - marks;
    return { x: anchor - textWidth, y, align: "right", anchor };
  }
  return { x: box.x + LINE_INSET, y, align: "left", anchor: box.x + LINE_INSET };
}

// Where a node's marks start, after its words.
export function mindMarksX(place: MindTextPlace, textWidth: number): number {
  return place.x + textWidth + MARKS_GAP;
}
