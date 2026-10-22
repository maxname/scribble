import { describe, expect, it } from "vitest";
import {
  FRAME_ICON,
  FRAME_ICON_GAP,
  FRAME_ICON_ROOM,
  FRAME_LABEL_GAP,
  FRAME_NAME_CARET,
  frameIconRoom,
  frameLabelPlace,
  frameNameFieldWidth,
  lineLabelPatch,
  MIND_TEXT,
  mindMarksX,
  mindTextPlace,
} from "./label-layout";
import { LINE_LABEL_PADDING } from "./text";

describe("lineLabelPatch", () => {
  it("is as wide as the words plus padding, trimmed to the glyphs' height", () => {
    // One line of 14 px at 1.25: 17.5 tall, leading 1.75 + 1.68 each side.
    const patch = lineLabelPatch({ x: 100, y: 50 }, 40, 17.5, 14, 1.25);
    const leading = (14 * 0.25) / 2 + 14 * 0.12;
    expect(patch.x).toBe(100 - LINE_LABEL_PADDING);
    expect(patch.width).toBe(40 + 2 * LINE_LABEL_PADDING);
    expect(patch.y).toBeCloseTo(50 + leading - LINE_LABEL_PADDING);
    expect(patch.height).toBeCloseTo(17.5 - 2 * leading + 2 * LINE_LABEL_PADDING);
  });

  it("grows with the label's own line height, line by line", () => {
    const one = lineLabelPatch({ x: 0, y: 0 }, 30, 28, 14, 2);
    const two = lineLabelPatch({ x: 0, y: 0 }, 30, 56, 14, 2);
    expect(two.height - one.height).toBe(28);
    expect(two.y).toBe(one.y);
  });

  it("still has room for a caret round no words", () => {
    const patch = lineLabelPatch({ x: 10, y: 0 }, 0, 17.5, 14, 1.25);
    expect(patch.width).toBe(2 * LINE_LABEL_PADDING);
    expect(patch.height).toBeGreaterThan(0);
  });
});

describe("frameLabelPlace", () => {
  it("puts the words after the type icon when the frame is wide enough", () => {
    const place = frameLabelPlace({ x: 100, y: 200 }, 320, 14.35);
    expect(place.iconRoom).toBe(FRAME_ICON + FRAME_ICON_GAP);
    expect(place.x).toBe(100 + FRAME_ICON + FRAME_ICON_GAP);
    expect(place.y).toBeCloseTo(200 - 14.35 - FRAME_LABEL_GAP);
    expect(place.room).toBe(320 - FRAME_ICON - FRAME_ICON_GAP);
    // The icon is centred on the words' line, at the frame's edge.
    expect(place.icon.x).toBe(100);
    expect(place.icon.y + FRAME_ICON / 2).toBeCloseTo(place.y + 14.35 / 2);
  });

  it("leaves the icon out on a narrow frame", () => {
    expect(frameIconRoom(FRAME_ICON_ROOM - 1)).toBe(0);
    expect(frameIconRoom(FRAME_ICON_ROOM)).toBe(FRAME_ICON + FRAME_ICON_GAP);
    const place = frameLabelPlace({ x: 100, y: 200 }, 40, 14);
    expect(place.x).toBe(100);
    expect(place.room).toBe(40);
  });
});

describe("frameNameFieldWidth", () => {
  // A 120 px frame: 102 px for the name after the icon.
  const place = frameLabelPlace({ x: 568 - 18, y: 240 }, 120, 14.35);

  it("is as wide as a short name with room for the caret", () => {
    expect(frameNameFieldWidth(place, 60.4)).toBe(61 + FRAME_NAME_CARET);
  });

  it("stops at the room the drawn name has, however long the name", () => {
    expect(place.room).toBe(102);
    expect(frameNameFieldWidth(place, 300.7)).toBe(102);
    expect(place.x + frameNameFieldWidth(place, 300.7)).toBe(550 + 120);
    // A name just shorter than the room: its caret still stays inside.
    expect(frameNameFieldWidth(place, 100)).toBe(102);
  });

  it("keeps room for the caret on a frame too narrow for a letter", () => {
    const tiny = frameLabelPlace({ x: 0, y: 0 }, 2, 14);
    expect(frameNameFieldWidth(tiny, 80)).toBe(FRAME_NAME_CARET);
  });
});

describe("mindTextPlace", () => {
  const box = { x: 100, y: 50, width: 80, height: 34 };

  it("centres the words and their marks in a pill, the words' middle staying put", () => {
    const place = mindTextPlace({ box, level: "pill", side: 1 }, 30, 14, 0);
    expect(place).toMatchObject({ align: "center", anchor: 140, x: 125, y: 60 });
    // Marks after the words move them left by half their room.
    const marked = mindTextPlace({ box, level: "pill", side: 1 }, 30, 14, 14);
    expect(marked.anchor).toBe(140 - (6 + 14) / 2);
    expect(marked.x + 30 / 2).toBe(marked.anchor);
    expect(mindMarksX(marked, 30)).toBe(marked.x + 30 + 6);
    // Other words keep the same middle.
    expect(mindTextPlace({ box, level: "pill", side: 1 }, 50, 14, 14).anchor).toBe(marked.anchor);
  });

  it("starts words on a line at its left on the right side", () => {
    const place = mindTextPlace({ box, level: "line", side: 1 }, 30, 14, 0);
    expect(place).toMatchObject({ align: "left", anchor: 105, x: 105 });
    // Above the line's middle: the line is their underline.
    expect(place.y).toBe(50 + (34 - 4 - 14) / 2);
  });

  it("ends words on a line at the branch on the left side", () => {
    const place = mindTextPlace({ box, level: "small", side: -1 }, 30, 13, 0);
    expect(place).toMatchObject({ align: "right", anchor: 175, x: 145 });
    const marked = mindTextPlace({ box, level: "small", side: -1 }, 30, 13, 14);
    expect(marked.anchor).toBe(175 - 6 - 14);
    expect(marked.x + 30).toBe(marked.anchor);
  });

  it("draws each level in its own weight", () => {
    expect([MIND_TEXT.center, MIND_TEXT.pill, MIND_TEXT.line, MIND_TEXT.small]).toEqual([
      { size: 17, weight: "600", color: "#ffffff" },
      { size: 13, weight: "600", color: "#28211d" },
      { size: 12.5, weight: "500", color: "#28211d" },
      { size: 11.5, weight: "400", color: "#3b3430" },
    ]);
  });
});
