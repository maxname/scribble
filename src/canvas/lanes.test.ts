import { describe, expect, it } from "vitest";
import {
  LANE_HEADER,
  laneAt,
  laneBoxes,
  laneEdgeAt,
  laneMembers,
  moveLane,
  parseLanes,
  resizeLane,
} from "./lanes";

const node = { x: 0, y: 0, width: 800, height: 300 };
const settings = parseLanes({
  items: [
    { id: "a", title: "Источники", size: 100 },
    { id: "b", title: "ETL", subtitle: "команда данных", size: 100 },
    { id: "c", title: "Хранилище", size: 100 },
  ],
});

describe("parseLanes", () => {
  it("keeps valid lanes and drops duplicates", () => {
    const parsed = parseLanes({
      items: [{ id: "a", title: "A", size: 80 }, { id: "a" }, { title: "no id" }],
      vertical: true,
    });
    expect(parsed).toEqual({ items: [{ id: "a", title: "A", size: 80 }], vertical: true });
  });

  it("always has a lane", () => {
    expect(parseLanes(null).items).toHaveLength(1);
  });
});

describe("laneBoxes", () => {
  it("shares the height by the sizes, the header on the left", () => {
    const boxes = laneBoxes({ ...node, height: 600 }, settings);
    expect(boxes.map((lane) => lane.box.y)).toEqual([0, 200, 400]);
    expect(boxes[1]?.header).toEqual({ x: 0, y: 200, width: LANE_HEADER, height: 200 });
    expect(boxes[1]?.body.x).toBe(LANE_HEADER);
  });

  it("stands lanes as columns", () => {
    const boxes = laneBoxes(
      { x: 0, y: 0, width: 300, height: 500 },
      { ...settings, vertical: true },
    );
    expect(boxes.map((lane) => lane.box.x)).toEqual([0, 100, 200]);
    expect(boxes[0]?.header.height).toBe(48);
  });
});

describe("membership", () => {
  it("puts a block in the lane of its centre", () => {
    const members = laneMembers(node, settings, [
      { id: "1c", box: { x: 200, y: 20, width: 100, height: 56 } },
      { id: "etl", box: { x: 400, y: 90, width: 100, height: 56 } },
      { id: "out", box: { x: 900, y: 20, width: 100, height: 56 } },
    ]);
    expect([...members]).toEqual([
      ["1c", 0],
      ["etl", 1],
    ]);
    expect(laneAt(node, settings, { x: 10, y: 250 })).toBe(2);
  });

  it("finds a lane's bottom edge", () => {
    expect(laneEdgeAt(node, settings, { x: 300, y: 102 }, 5)).toBe(0);
    expect(laneEdgeAt(node, settings, { x: 300, y: 150 }, 5)).toBe(-1);
  });
});

describe("resizeLane and moveLane", () => {
  it("shifts the lanes after a resized one", () => {
    const resized = resizeLane(node, settings, 0, 160);
    expect(resized.length).toBe(360);
    expect(resized.shifts).toEqual([0, 60, 60]);
    expect(resized.settings.items.map((lane) => lane.size)).toEqual([160, 100, 100]);
  });

  it("swaps a lane with its neighbour, blocks along", () => {
    const tall = {
      ...settings,
      items: settings.items.map((l, i) => ({ ...l, size: i === 0 ? 200 : 100 })),
    };
    const moved = moveLane({ ...node, height: 400 }, tall, 0, 1);
    expect(moved?.settings.items.map((lane) => lane.id)).toEqual(["b", "a", "c"]);
    expect(moved?.shifts).toEqual([100, -200, 0]);
    expect(moveLane(node, settings, 0, -1)).toBeNull();
  });
});
