import { describe, expect, it } from "vitest";
import {
  nearestSide,
  PORT_TAG_CLEAR,
  PORT_TAG_DISTANCE,
  parsePorts,
  portChipBox,
  portLabel,
  portTag,
  portTagDistance,
  portTagPlace,
} from "./block-ports";
import { resolveConnectors } from "./connectors";
import type { StyledNode } from "./doc";
import { DEFAULT_STYLE } from "./style";

describe("block ports", () => {
  it("keeps valid ports, number without its colon", () => {
    expect(
      parsePorts([
        { id: "p1", side: "left", t: 0.5, number: ":5432", protocol: "SQL" },
        { id: "p1", side: "top", t: 0.5 },
        { id: "p2", side: "diagonal", t: 0.5 },
        { id: "p3", side: "top", t: 2 },
      ]),
    ).toEqual([
      { id: "p1", side: "left", t: 0.5, number: "5432", protocol: "SQL" },
      { id: "p3", side: "top", t: 0.95 },
    ]);
  });

  it("labels a free port with number and protocol, a used one with the number", () => {
    const port = { id: "p", side: "left" as const, t: 0.5, number: "5432", protocol: "SQL" };
    expect(portLabel(port, false)).toBe(":5432 SQL");
    expect(portLabel(port, true)).toBe(":5432");
    expect(portLabel({ ...port, number: undefined }, true)).toBe("SQL");
  });

  it("shows a used port's number on its line, else a protocol the label lacks", () => {
    const port = { id: "p", side: "left" as const, t: 0.5, number: "5432", protocol: "SQL" };
    expect(portTag(port, "SQL")).toBe(":5432");
    expect(portTag({ ...port, number: undefined }, "SQL")).toBe("");
    expect(portTag({ ...port, number: undefined }, "")).toBe("SQL");
    expect(portTag({ id: "p", side: "top", t: 0.5 }, "")).toBe("");
  });

  it("centres the number on the line, PORT_TAG_DISTANCE out from the block", () => {
    // Leaving a right-side port to the right, then down.
    const path = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 100 },
    ];
    expect(PORT_TAG_DISTANCE).toBe(18);
    expect(portTagPlace(path, "start")).toEqual({ x: 10, y: 8 });
    // From the other end, back along the line.
    expect(portTagPlace(path, "end")).toEqual({ x: 10, y: 82 });
    // A short line: at most halfway, so its two ends' numbers do not cross.
    expect(
      portTagPlace(
        [
          { x: 0, y: 0 },
          { x: 20, y: 0 },
        ],
        "start",
      ),
    ).toEqual({ x: 10, y: 0 });
  });

  it("keeps a wide number's patch off the block", () => {
    const size = { width: 40, height: 16 };
    // Down from a bottom port: the patch is 16 tall, 18px out is clear.
    const down = [
      { x: 0, y: 0 },
      { x: 0, y: 100 },
    ];
    expect(portTagDistance(down, "start", size)).toBe(PORT_TAG_DISTANCE);
    // Sideways from a left port: half its 40px plus PORT_TAG_CLEAR.
    const left = [
      { x: -100, y: 0 },
      { x: 0, y: 0 },
    ];
    expect(portTagDistance(left, "end", size)).toBe(20 + PORT_TAG_CLEAR);
  });

  it("puts a free port's chip outside the block, beyond its dot", () => {
    const size = { width: 60, height: 18 };
    const at = { x: 100, y: 50 };
    expect(portChipBox(at, "left", size, 8)).toEqual({ x: 32, y: 41, width: 60, height: 18 });
    expect(portChipBox(at, "right", size, 8)).toEqual({ x: 108, y: 41, width: 60, height: 18 });
    expect(portChipBox(at, "top", size, 8)).toEqual({ x: 70, y: 24, width: 60, height: 18 });
    expect(portChipBox(at, "bottom", size, 8)).toEqual({ x: 70, y: 58, width: 60, height: 18 });
  });

  it("finds the side a point is nearest to", () => {
    expect(nearestSide({ x: 0, y: 0, width: 200, height: 100 }, { x: 150, y: 98 })).toEqual({
      side: "bottom",
      t: 0.75,
      distance: 2,
    });
  });

  it("measures to the side itself, not to its line drawn on past the corners", () => {
    // In line with the left side, far below the block: no side is near.
    const far = nearestSide({ x: 0, y: 0, width: 200, height: 100 }, { x: 0.5, y: 300 });
    expect(far.distance).toBeGreaterThan(100);
    // Just off a corner: near, at the end of a side.
    const corner = nearestSide({ x: 0, y: 0, width: 200, height: 100 }, { x: 203, y: -4 });
    expect(corner.distance).toBe(5);
  });

  it("puts a line end on its port, not on the side's slot", () => {
    const block = (id: string, x: number): StyledNode => ({
      id,
      type: "rect",
      x,
      y: 0,
      width: 160,
      height: 80,
      style: DEFAULT_STYLE,
      text: "",
    });
    const pg = {
      ...block("pg", 400),
      ports: [{ id: "p", side: "left" as const, t: 0.25 }],
    } as StyledNode;
    const line: StyledNode = {
      id: "l",
      type: "line",
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 0,
      startBinding: { nodeId: "af", side: "right" },
      endBinding: { nodeId: "pg", side: "left", port: "p" },
      style: { ...DEFAULT_STYLE, routing: "straight" },
      text: "",
    };
    const resolved = resolveConnectors([block("af", 0), pg, line]).find((node) => node.id === "l");
    expect(resolved?.type === "line" && Math.round(resolved.y2)).toBe(20);
  });
});
