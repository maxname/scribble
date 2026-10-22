import { describe, expect, it } from "vitest";
import { guideTargets, shortName, snapToGuides } from "./guides";

const box = (x: number, y: number, width = 100, height = 40) => ({ x, y, width, height });

describe("snapToGuides", () => {
  it("lines a centre up with a neighbour's when close, closer than the grid", () => {
    const moving = box(0, 200, 60, 40);
    const target = { box: box(200, 0, 120, 40), name: "PROD" };
    // Pointer moved 228 → centre at 258, the target's centre is 260.
    const snap = snapToGuides(moving, [target], { x: 228, y: 0 }, { x: 224, y: 0 }, 6);
    expect(snap.delta.x).toBe(230);
    expect(snap.lines).toEqual([
      { axis: "x", at: 260, from: 0, to: 240, label: "= PROD", near: "from" },
    ]);
  });

  it("keeps the grid when nothing is near", () => {
    const snap = snapToGuides(
      box(0, 0),
      [{ box: box(500, 500), name: "A" }],
      { x: 7, y: 9 },
      { x: 0, y: 16 },
      6,
    );
    expect(snap.delta).toEqual({ x: 0, y: 16 });
    expect(snap.lines).toEqual([]);
  });

  it("draws the guide through the middles when a same-sized neighbour lines up whole", () => {
    const prod = { box: box(400, 0, 100, 40), name: "PROD" };
    const snap = snapToGuides(box(0, 3, 100, 40), [prod], { x: 0, y: 0 }, { x: 0, y: 0 }, 6);
    expect(snap.delta).toEqual({ x: 0, y: -3 });
    expect(snap.lines.map((line) => [line.axis, line.at])).toEqual([["y", 20]]);
  });

  it("evens out the gaps between neighbours in a column", () => {
    const top = { box: box(0, 0, 100, 40), name: "A" };
    const bottom = { box: box(0, 200, 100, 40), name: "C" };
    // Room 40…200 for a 40-high box: even gaps put it at 100.
    const snap = snapToGuides(
      box(300, 97, 100, 40),
      [top, bottom],
      { x: -300, y: 0 },
      { x: -304, y: 0 },
      6,
    );
    expect(snap.delta).toEqual({ x: -300, y: 3 });
    expect(snap.gaps.map((gap) => gap.size)).toEqual([60, 60]);
    // In the gaps' middles, two thirds across the box (off the joining line).
    expect(snap.gaps.map((gap) => gap.at)).toEqual([
      { x: 0 + 200 / 3, y: 70 },
      { x: 0 + 200 / 3, y: 170 },
    ]);
  });
});

describe("guideTargets", () => {
  // The mockup's 3.4: DEV and PROD contours side by side, a ClickHouse in each.
  const nodes = [
    { id: "dev", box: box(296, 148, 268, 472), name: "DEV · Контур разработки", container: true },
    {
      id: "prod",
      box: box(584, 148, 268, 472),
      name: "PROD · Продуктивный контур",
      container: true,
    },
    { id: "dev-pg", box: box(312, 348, 236, 52), name: "Postgres Pro", container: false },
    { id: "dev-ch", box: box(312, 430, 236, 52), name: "ClickHouse", container: false },
    { id: "prod-ch", box: box(600, 430, 236, 52), name: "ClickHouse", container: false },
    { id: "far", box: box(0, 900, 100, 40), name: "Где-то", container: false },
  ];
  const parents: Record<string, string> = {
    "dev-pg": "dev",
    "dev-ch": "dev",
    "prod-ch": "prod",
    dev: "frame",
    prod: "frame",
  };
  const parentOf = (id: string) => parents[id] ?? null;

  it("takes the holder first, the siblings, and the blocks beside named by their container", () => {
    const targets = guideTargets(nodes, parentOf, new Set(["dev-ch"]), "dev");
    expect(targets.map((target) => [target.name, target.holds ?? false])).toEqual([
      ["DEV · Контур разработки", true],
      ["Postgres Pro", false],
      ["PROD", false],
    ]);
  });

  it("says «= PROD» across and «центр колонки» for the holder's middle", () => {
    const targets = guideTargets(nodes, parentOf, new Set(["dev-ch"]), "dev");
    // Dragged 3px down and kept in its column.
    const snap = snapToGuides(box(312, 430, 236, 52), targets, { x: 0, y: 3 }, { x: 0, y: 0 }, 6);
    expect(snap.delta).toEqual({ x: 0, y: 0 });
    expect(snap.lines.map((line) => [line.axis, line.label, line.near])).toEqual([
      ["x", "центр колонки", "to"],
      ["y", "= PROD", "to"],
    ]);
    // The blocks beside are lined up with, not spaced from.
    expect(snap.gaps.filter((gap) => gap.axis === "x")).toEqual([]);
  });

  it("prefers the column's centre to a closer edge of a block elsewhere", () => {
    const holder = { box: box(0, 0, 300, 400), name: "DEV", holds: true };
    // A block above whose left edge is 1px off; the centre is 3px off.
    const above = { box: box(48, -200, 200, 40), name: "JSON" };
    const snap = snapToGuides(
      box(50, 200, 206, 40),
      [above, holder],
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      6,
    );
    expect(snap.delta.x).toBe(-3);
    expect(snap.lines.filter((line) => line.axis === "x").map((line) => line.label)).toEqual([
      "центр колонки",
    ]);
  });

  it("shortens a container's name to its first part", () => {
    expect(shortName("PROD · Продуктивный контур")).toBe("PROD");
    expect(shortName("Ядро")).toBe("Ядро");
  });
});
