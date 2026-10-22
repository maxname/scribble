import { describe, expect, it } from "vitest";
import {
  boxHolds,
  diagramHoverChip,
  NO_PLUS,
  nextPlus,
  PLUS_DELAY_MS,
  type PlusObstacles,
  plusPlaces,
  plusSize,
  plusUnder,
  plusWake,
} from "./hover";

const NONE: PlusObstacles = { paths: [], boxes: [], blocks: [], borders: [] };
const BLOCK = { x: 100, y: 100, width: 160, height: 96 };
const SIZE = plusSize(1);

describe("plusSize", () => {
  it("keeps the rings 14–20 px across", () => {
    expect(plusSize(1)).toEqual({ radius: 10, offset: 15 });
    expect(plusSize(2).radius).toBe(10);
    expect(plusSize(0.8).radius).toBe(8);
    expect(plusSize(0.6).radius).toBe(7);
    expect(plusSize(0.1)).toEqual({ radius: 7, offset: 10 });
  });
});

describe("plusPlaces", () => {
  it("puts a «+» just outside the middle of each side", () => {
    expect(plusPlaces(BLOCK, SIZE, NONE)).toEqual({
      top: { x: 180, y: 85 },
      right: { x: 275, y: 148 },
      bottom: { x: 180, y: 211 },
      left: { x: 85, y: 148 },
    });
  });

  it("shows none round a block too small on screen", () => {
    expect(plusPlaces({ ...BLOCK, height: 39 }, SIZE, NONE)).toEqual({});
  });

  it("skips the sides asked", () => {
    expect(Object.keys(plusPlaces(BLOCK, SIZE, NONE, ["top"]))).toEqual([
      "right",
      "bottom",
      "left",
    ]);
  });

  it("moves a «+» off a line leaving the middle of its side", () => {
    // A line from the right side's middle out to the right.
    const line = [
      { x: 260, y: 148 },
      { x: 500, y: 148 },
    ];
    const places = plusPlaces(BLOCK, SIZE, { ...NONE, paths: [line] });
    expect(places.right?.x).toBe(275);
    expect(places.right?.y).not.toBe(148);
    expect(Math.abs((places.right?.y ?? 0) - 148)).toBeGreaterThan(SIZE.radius + 3);
  });

  it("skips a side whose every spot is taken", () => {
    // A container's border runs just past the left side.
    const border = { x: 88, y: 0, width: 400, height: 400 };
    expect(plusPlaces(BLOCK, SIZE, { ...NONE, borders: [border] }).left).toBeUndefined();
  });

  it("keeps clear of a caption and of a neighbour's gap", () => {
    // A caption over the top «+», a block 30 px below the bottom one.
    const caption = { x: 120, y: 70, width: 130, height: 16 };
    const below = { x: 100, y: 226, width: 160, height: 96 };
    const places = plusPlaces(BLOCK, SIZE, { ...NONE, boxes: [caption], blocks: [below] });
    expect(places.top).toBeUndefined();
    expect(places.bottom).toBeUndefined();
    expect(places.right).toBeDefined();
  });

  it("keeps an arrowhead's width clear near a line's end", () => {
    // A line ending on the left side, its head 6 px off the «+» line.
    const line = [
      { x: 0, y: 148 - 8 - 10 },
      { x: 100, y: 148 - 8 - 10 },
    ];
    const places = plusPlaces({ ...BLOCK, height: 40 }, SIZE, { ...NONE, paths: [line] });
    expect(places.left).toBeUndefined();
  });
});

describe("plusUnder", () => {
  it("finds the «+» under the pointer", () => {
    const places = plusPlaces(BLOCK, SIZE, NONE);
    expect(plusUnder(places, SIZE, { x: 277, y: 150 })).toBe("right");
    expect(plusUnder(places, SIZE, { x: 300, y: 150 })).toBeNull();
  });
});

describe("nextPlus", () => {
  it("shows the selected block's «+» at once", () => {
    expect(nextPlus(NO_PLUS, "a", "a", 0)).toEqual({ shown: "a", pending: null });
  });

  it("waits for the pointer to rest on another block", () => {
    let state = nextPlus(NO_PLUS, "a", null, 1000);
    expect(state).toEqual({ shown: null, pending: { id: "a", since: 1000 } });
    expect(plusWake(state, 1200)).toBe(PLUS_DELAY_MS - 200);
    state = nextPlus(state, "a", null, 1200);
    expect(state.shown).toBeNull();
    state = nextPlus(state, "a", null, 1000 + PLUS_DELAY_MS);
    expect(state).toEqual({ shown: "a", pending: null });
    expect(plusWake(state, 2000)).toBeNull();
  });

  it("starts again on another block and forgets when the pointer leaves", () => {
    let state = nextPlus(NO_PLUS, "a", null, 0);
    state = nextPlus(state, "b", null, 500);
    expect(state.pending).toEqual({ id: "b", since: 500 });
    expect(nextPlus(state, "b", null, 700).shown).toBeNull();
    expect(nextPlus(state, null, null, 700)).toEqual(NO_PLUS);
  });

  it("keeps the shown block's «+» while it stays hovered", () => {
    const shown = { shown: "a", pending: null };
    expect(nextPlus(shown, "a", null, 5)).toEqual(shown);
    expect(nextPlus(shown, "b", null, 5)).toEqual({
      shown: null,
      pending: { id: "b", since: 5 },
    });
  });
});

it("names the diagram and how to go in", () => {
  expect(diagramHoverChip("Последовательность")).toBe(
    "Последовательность · двойной клик — редактировать",
  );
});

describe("a backdrop block", () => {
  it("holds a block lying in it, so it is kept clear of as a border, not a neighbour", () => {
    const backdrop = { x: 40, y: 40, width: 400, height: 300 };
    expect(boxHolds(backdrop, BLOCK)).toBe(true);
    expect(boxHolds(BLOCK, backdrop)).toBe(false);
    // As a neighbour it takes every side; as a border none.
    expect(plusPlaces(BLOCK, SIZE, { ...NONE, blocks: [backdrop] })).toEqual({});
    expect(Object.keys(plusPlaces(BLOCK, SIZE, { ...NONE, borders: [backdrop] }))).toHaveLength(4);
  });
});
