import { describe, expect, it } from "vitest";
import { nearestSide, parsePorts, portLabel } from "./block-ports";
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
