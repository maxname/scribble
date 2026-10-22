import { describe, expect, it } from "vitest";
import { placedReadingOrder, readingOrder } from "./reading-order";

const box = (id: string, x: number, y: number, width = 100, height = 100) => ({
  id,
  x,
  y,
  width,
  height,
});

describe("readingOrder", () => {
  const ids = (items: { id: string }[]) => items.map((item) => item.id);

  it("reads rows top to bottom, each left to right", () => {
    const items = [box("d", 200, 300), box("b", 200, 0), box("c", 0, 290), box("a", 0, 10)];
    expect(ids(readingOrder(items, (item) => item))).toEqual(["a", "b", "c", "d"]);
  });

  it("starts a new row below half the shorter height", () => {
    expect(ids(readingOrder([box("a", 300, 0), box("b", 0, 60)], (item) => item))).toEqual([
      "a",
      "b",
    ]);
    expect(ids(readingOrder([box("a", 300, 0), box("b", 0, 40)], (item) => item))).toEqual([
      "b",
      "a",
    ]);
  });

  it("keeps the given order for equal boxes and handles flat ones", () => {
    const items = [box("a", 0, 0, 100, 0), box("b", 0, 0, 100, 0), box("c", -50, 0, 10, 0)];
    expect(ids(readingOrder(items, (item) => item))).toEqual(["c", "a", "b"]);
  });
});

describe("placedReadingOrder", () => {
  it("reads placed frames by rows, those without a place last as given", () => {
    const frames = [
      { id: "c", x: 0, y: 1200, width: 1600, height: 1100 },
      // A few pixels lower than «a»: still on its row.
      { id: "b", x: 1700, y: 12, width: 1600, height: 1100 },
      { id: "a", x: 0, y: 0, width: 1600, height: 1100 },
      { id: "old" },
      { id: "d", x: 1700, y: 1200, width: 1600, height: 1100 },
    ];
    expect(placedReadingOrder(frames).map((frame) => frame.id)).toEqual([
      "a",
      "b",
      "c",
      "d",
      "old",
    ]);
  });
});
