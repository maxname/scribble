// Where a label's words sit, for the canvas and for the field that edits
// them alike: the canvas draws the words (render.ts), and while they are
// edited a DOM field over them takes their place (editor.ts
// positionTextarea). Both place the words with these, so starting or ending
// editing moves nothing. Pure math; text is measured by the caller (Pixi on
// the canvas).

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
