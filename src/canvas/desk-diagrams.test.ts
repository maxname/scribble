import { describe, expect, it } from "vitest";
import { contrastRatio, DESK_STROKE_CONTRAST, DESK_TEXT_CONTRAST } from "./desk";
import { DESK_DIAGRAM_INK, diagramInk, PRINT_INK } from "./desk-diagrams";
import { MIND_TEXT } from "./label-layout";
import { MIND_COLOR_INFO } from "./mindmap";
import { FRAGMENT_INFO, SEQ_TONE_INFO } from "./sequence";
import { resolveColor } from "./style";
import { DARK_DESK } from "./surface";

const hex = (value: string) => resolveColor(value, false);
// The print colours the diagrams draw straight on the desk: arrows, replies,
// the empty place, lifelines, dividers, branches, the note mark; words:
// participants' names and captions, a map's words on a line.
const LINES = [
  0x3b3430,
  0x8a817c,
  0xa39a94,
  hex("#c9c1bc"),
  ...Object.values(SEQ_TONE_INFO).map((tone) => hex(tone.border)),
  ...Object.values(FRAGMENT_INFO).map((info) => hex(info.border)),
  ...Object.values(MIND_COLOR_INFO).map((tone) => hex(tone.line)),
];
const WORDS = [
  hex("#28211d"),
  hex("#706762"),
  0xa39a94,
  hex(MIND_TEXT.line.color),
  hex(MIND_TEXT.small.color),
];

describe("diagrams on the dark desk", () => {
  it("leaves the print colours alone on a sheet", () => {
    expect(diagramInk(false)).toBe(PRINT_INK);
    expect(PRINT_INK.line(0x3b3430)).toBe(0x3b3430);
    expect(PRINT_INK.fill(0xf8f5fe)).toBe(0xf8f5fe);
  });

  it("lifts lines and words on the bare desk until they read", () => {
    const ink = diagramInk(true);
    expect(ink).toBe(DESK_DIAGRAM_INK);
    for (const color of LINES) {
      expect(contrastRatio(ink.line(color), DARK_DESK)).toBeGreaterThanOrEqual(
        DESK_STROKE_CONTRAST,
      );
    }
    for (const color of WORDS) {
      expect(contrastRatio(ink.words(color), DARK_DESK)).toBeGreaterThanOrEqual(DESK_TEXT_CONTRAST);
    }
    // The same colour maps the same way every time.
    expect(ink.words(0x28211d)).toBe(ink.words(0x28211d));
  });

  it("turns a fragment's tint dark and keeps its words readable on it", () => {
    const ink = diagramInk(true);
    for (const info of Object.values(FRAGMENT_INFO)) {
      const fill = ink.fill(hex(info.fill));
      expect(contrastRatio(fill, DARK_DESK)).toBeLessThan(2);
      expect(contrastRatio(ink.wordsOn(hex(info.tag), fill), fill)).toBeGreaterThanOrEqual(
        DESK_TEXT_CONTRAST,
      );
    }
  });
});
