import { seededRandom } from "@shared/testing";
import { describe, expect, it } from "vitest";
import {
  countCrossings,
  findRoute,
  pathCrosses,
  RoutedSegments,
  type Segment,
  segmentCrosses,
} from "./routing";

const box = { x: 100, y: -50, width: 100, height: 100 }; // straddles y = 0

describe("segmentCrosses", () => {
  it("detects axis-aligned segments through a box interior, not along its edges", () => {
    expect(segmentCrosses({ x: 0, y: 0 }, { x: 300, y: 0 }, box)).toBe(true);
    expect(segmentCrosses({ x: 0, y: -50 }, { x: 300, y: -50 }, box)).toBe(false);
    expect(segmentCrosses({ x: 150, y: -200 }, { x: 150, y: -60 }, box)).toBe(false);
  });
});

describe("findRoute", () => {
  it("goes round an obstacle with axis-aligned segments", () => {
    const route = findRoute({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 300, y: 0 }, { x: -1, y: 0 }, [
      box,
    ]);
    expect(route).not.toBeNull();
    const path = route ?? [];
    expect(path[0]).toEqual({ x: 0, y: 0 });
    expect(path.at(-1)).toEqual({ x: 300, y: 0 });
    expect(pathCrosses(path, [box])).toBe(false);
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1] as { x: number; y: number };
      const b = path[i] as { x: number; y: number };
      expect(a.x === b.x || a.y === b.y).toBe(true);
    }
  });

  it("returns null when walled in", () => {
    const walls = [
      { x: -100, y: -100, width: 200, height: 40 },
      { x: -100, y: 60, width: 200, height: 40 },
      { x: -100, y: -100, width: 40, height: 200 },
      { x: 60, y: -100, width: 40, height: 200 },
    ];
    expect(
      findRoute({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 500, y: 0 }, { x: -1, y: 0 }, walls),
    ).toBeNull();
  });

  it("returns null for an end inside an obstacle, unless it starts there", () => {
    const end = { x: 150, y: 0 };
    const right = { x: 1, y: 0 };
    expect(findRoute({ x: 0, y: 0 }, right, end, { x: -1, y: 0 }, [box])).toBeNull();
    expect(findRoute(end, right, end, { x: -1, y: 0 }, [box])).toEqual([end]);
  });
});

describe("crossings with other lines", () => {
  const wall: Segment = [
    { x: 150, y: -1000 },
    { x: 150, y: 1000 },
  ];

  it("counts proper crossings only (not touching ends or running along)", () => {
    const path = [
      { x: 0, y: 0 },
      { x: 300, y: 0 },
    ];
    expect(countCrossings(path, [wall])).toBe(1);
    expect(
      countCrossings(path, [
        [
          { x: 150, y: 0 },
          { x: 150, y: 100 },
        ],
      ]),
    ).toBe(0);
    expect(
      countCrossings(path, [
        [
          { x: 100, y: 0 },
          { x: 200, y: 0 },
        ],
      ]),
    ).toBe(0);
  });

  it("crosses when there is no way round", () => {
    const route = findRoute(
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 300, y: 0 },
      { x: -1, y: 0 },
      [],
      [wall],
    );
    expect(route).toEqual([
      { x: 0, y: 0 },
      { x: 150, y: 0 },
      { x: 300, y: 0 },
    ]);
  });
});

describe("RoutedSegments", () => {
  it("finds the segments meeting a box, in the order they were added", () => {
    const next = seededRandom(9);
    const coord = () => Math.round(next() * 200) * 16;
    const routed = new RoutedSegments();
    const all: Segment[] = [];
    for (let i = 0; i < 500; i++) {
      const a = { x: coord(), y: coord() };
      const b = next() < 0.5 ? { x: a.x, y: coord() } : { x: coord(), y: a.y };
      routed.add(a, b);
      all.push([a, b]);
    }
    expect(routed.size).toBe(500);
    for (let k = 0; k < 200; k++) {
      const x1 = coord() - 400;
      const y1 = coord() - 400;
      const x2 = x1 + coord() / 4;
      const y2 = y1 + coord() / 4;
      expect(routed.near(x1, y1, x2, y2)).toEqual(
        all.filter(
          ([a, b]) =>
            Math.max(a.x, b.x) >= x1 &&
            Math.min(a.x, b.x) <= x2 &&
            Math.max(a.y, b.y) >= y1 &&
            Math.min(a.y, b.y) <= y2,
        ),
      );
      const path = [
        { x: x1, y: y1 },
        { x: x2, y: y1 },
        { x: x2, y: y2 },
      ];
      expect(countCrossings(path, routed.nearPath(path))).toBe(countCrossings(path, all));
    }
  });
});
