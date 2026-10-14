import { describe, expect, it } from "vitest";
import {
  FRAME_ICON,
  FRAME_ICON_GAP,
  FRAME_ICON_ROOM,
  FRAME_LABEL_GAP,
  frameIconRoom,
  frameLabelPlace,
  lineLabelPatch,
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
