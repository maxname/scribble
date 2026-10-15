// Where a label's words sit, for the canvas and for the field that edits
// them alike: the canvas draws the words (render.ts, render-mindmap.ts, the
// editor's frame names), and while they are edited a DOM field over them
// takes their place (editor.ts positionTextarea, MindEditInput.tsx). Both
// place the words with these, so starting or ending editing moves nothing.
// Pure math; text is measured by the caller (Pixi on the canvas).

import type { Box, Point } from "./geometry";
import type { LaidMindNode, MindLevel } from "./mindmap";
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
// The type icon before a frame's name (screen px), shown when the frame is at
// least FRAME_ICON_ROOM wide on screen.
export const FRAME_ICON = 12;
export const FRAME_ICON_GAP = 6;
export const FRAME_ICON_ROOM = 64;

export interface FrameLabelPlace {
  // The words' top-left (screen px).
  x: number;
  y: number;
  // Room the icon takes before the words (0: no icon), and the room left for
  // the words (they are cut with an ellipsis to it).
  iconRoom: number;
  room: number;
  // The icon's top-left.
  icon: Point;
}

// The room the icon takes before the name of a frame `width` screen px wide.
export function frameIconRoom(width: number): number {
  return width >= FRAME_ICON_ROOM ? FRAME_ICON + FRAME_ICON_GAP : 0;
}

// A frame's name over its top-left `corner` (screen px), for a frame `width`
// screen px wide and words `textHeight` tall: the icon first when there is
// room for it, the words after it, `FRAME_LABEL_GAP` above the frame.
export function frameLabelPlace(corner: Point, width: number, textHeight: number): FrameLabelPlace {
  const iconRoom = frameIconRoom(width);
  const y = corner.y - textHeight - FRAME_LABEL_GAP;
  return {
    x: corner.x + iconRoom,
    y,
    iconRoom,
    room: width - iconRoom,
    icon: { x: corner.x, y: y + (textHeight - FRAME_ICON) / 2 },
  };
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
export function mindTextPlace(
  laid: Pick<LaidMindNode, "box" | "level" | "side">,
  textWidth: number,
  textHeight: number,
  marksWidth: number,
): MindTextPlace {
  const { box, level } = laid;
  const marks = marksWidth > 0 ? MARKS_GAP + marksWidth : 0;
  if (level === "center" || level === "pill") {
    const anchor = box.x + (box.width - marks) / 2;
    return {
      x: anchor - textWidth / 2,
      y: box.y + (box.height - textHeight) / 2,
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
