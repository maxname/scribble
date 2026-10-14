// Where a label's words sit, for the canvas and for the field that edits
// them alike: the canvas draws the words (render.ts, the editor's frame
// names), and while they are edited a DOM field over them takes their place
// (editor.ts positionTextarea). Both place the words with these, so starting
// or ending editing moves nothing. Pure math; text is measured by the caller
// (Pixi on the canvas).

import type { Box, Point } from "./geometry";
import { LINE_LABEL_PADDING } from "./text";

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
