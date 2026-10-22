// How sequence diagrams and mind maps lying on the dark desk outside any
// sheet are drawn (pure; decision R1, stage 12): they keep their own colours —
// heads, pills, notes, word pills and the centre carry their own paper —,
// while what lies on the bare desk is lifted until it reads there, hue kept:
// lines (arrows, lifelines, branches, dividers) to 3:1, words (participants'
// names and captions, a map's words on a line) to 4.5:1, and a fragment's
// light tint becomes a dark tint of its hue with its words lifted on it.
// On a sheet (and in exports, PNG archives and thumbnails) nothing changes.
import { DESK_STROKE_CONTRAST, DESK_TEXT_CONTRAST, deskFill, readableOn } from "./desk";
import { toCss } from "./style";
import { DARK_DESK } from "./surface";

export interface DiagramInk {
  // A line drawn on the bare desk.
  line(color: number): number;
  // Words drawn on the bare desk.
  words(color: number): number;
  // A light background of the diagram's own lying on the desk (a fragment).
  fill(color: number): number;
  // Words drawn on such a background (`under`, as `fill` gave it).
  wordsOn(color: number, under: number): number;
}

const same = (color: number) => color;

// On a sheet: the print colours.
export const PRINT_INK: DiagramInk = { line: same, words: same, fill: same, wordsOn: same };

// Each mapping is made once per colour (a diagram redraws often).
function cached(map: (color: number) => number): (color: number) => number {
  const known = new Map<number, number>();
  return (color) => {
    let made = known.get(color);
    if (made === undefined) {
      made = map(color);
      known.set(color, made);
    }
    return made;
  };
}

// On the dark desk.
export const DESK_DIAGRAM_INK: DiagramInk = {
  line: cached((color) => readableOn(color, DARK_DESK, DESK_STROKE_CONTRAST)),
  words: cached((color) => readableOn(color, DARK_DESK, DESK_TEXT_CONTRAST)),
  fill: cached((color) => deskFill(toCss(color))),
  wordsOn: (color, under) => readableOn(color, under, DESK_TEXT_CONTRAST),
};

export function diagramInk(onDesk: boolean): DiagramInk {
  return onDesk ? DESK_DIAGRAM_INK : PRINT_INK;
}
