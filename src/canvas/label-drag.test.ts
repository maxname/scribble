// Dragging labels: a line's on its path, a bundled link's on its own part,
// a bundle's own words along its shared runs (label-drag.ts, bundle.ts).
import { pageDoc } from "@shared/page-doc";
import { describe, expect, it } from "vitest";
import {
  type Bundle,
  bundledLabelHome,
  bundleLabelLine,
  labelCentre,
  nearestStretch,
  parseBundle,
  parseBundleLabel,
  placedLabel,
} from "./bundle";
import { leaveBundle } from "./bundle-doc";
import { BUS_SOURCE, busFixture } from "./bus-fixture";
import { readNodes, type StyledNode } from "./doc";
import { linePath, type Point } from "./geometry";
import { dragBundleLabel, dragLabel } from "./label-drag";
import { deriveScene } from "./scene";
import { lineLabelBox, pointAlongPath } from "./text";

const p = (x: number, y: number): Point => ({ x, y });
const snap = (q: Point) => p(Math.round(q.x / 16) * 16, Math.round(q.y / 16) * 16);

describe("dragLabel", () => {
  const path = [p(0, 0), p(320, 0)];
  it("puts the centre on the grid point under the pointer, on the line nearby", () => {
    const at = p(101, 3);
    const placed = dragLabel(path, at, snap(at), 1, false);
    expect(placed.t).toBeCloseTo(96 / 320, 5);
    expect(placed.offset).toBe(0);
    expect(placed.atHome).toBe(false);
  });
  it("is drawn to its home within 8 screen px along the line", () => {
    expect(dragLabel(path, p(166, 0), p(160, 0), 1, false).t).toBe(0.5);
    expect(dragLabel(path, p(166, 0), p(160, 0), 1, false).atHome).toBe(true);
    // A home of its own (a bus link's: the middle of its last run).
    const home = 0.8;
    const placed = dragLabel(path, p(259, 0), p(256, 0), 1, false, home);
    expect(placed.t).toBe(home);
    // No home on this path: nothing attracts it.
    expect(dragLabel(path, p(166, 0), snap(p(166, 0)), 1, false, null).t).toBeCloseTo(0.5, 5);
    expect(dragLabel(path, p(166, 0), snap(p(166, 0)), 1, false, null).atHome).toBe(false);
  });
  it("goes beside the line further out (on the grid), freely with ⌥", () => {
    const at = p(100, 30);
    expect(dragLabel(path, at, snap(at), 1, false).offset).toBe(32);
    const free = dragLabel(path, at, snap(at), 1, true);
    expect(free.offset).toBe(30);
    expect(free.t).toBeCloseTo(100 / 320, 5);
    // Zoomed in, 6 screen px are fewer world px.
    expect(dragLabel(path, p(100, 4), p(96, 0), 2, true).offset).toBe(4);
  });
  it("stays on the path past its ends", () => {
    expect(dragLabel(path, p(-80, 0), p(-80, 0), 1, false).t).toBe(0);
    expect(dragLabel(path, p(500, 0), p(496, 0), 1, false).t).toBe(1);
  });
});

// The bus fixture (bus-fixture.ts) as the editor derives it, its source's
// bundle and links changed by `edit`.
const scene = (edit: (node: Record<string, unknown>) => Record<string, unknown> = (n) => n) =>
  deriveScene(
    readNodes(pageDoc(busFixture(true, "bus").map((node) => edit({ ...node })) as never)),
  );
const withSource =
  (fields: object, dy = 0) =>
  (node: Record<string, unknown>) =>
    node.id === BUS_SOURCE
      ? { ...node, y: (node.y as number) + dy, bundle: { ...(node.bundle as object), ...fields } }
      : node;
describe("a bundled link's label", () => {
  it("is read only with a fraction, clamped", () => {
    expect(parseBundleLabel({ t: 0.3, offset: 12 })).toEqual({ t: 0.3, offset: 12 });
    expect(parseBundleLabel({ t: 2 })).toEqual({ t: 1, offset: 0 });
    expect(parseBundleLabel({ t: "x" })).toBeNull();
    expect(parseBundleLabel(null)).toBeNull();
    // Only while the line is in a bundle.
    const nodes = readNodes(
      pageDoc([
        { id: "a", type: "line", x1: 0, y1: 0, x2: 10, y2: 0, bundleLabel: { t: 0.2 } },
      ] as never),
    );
    expect(nodes[0]?.type === "line" && nodes[0].bundleLabel).toBeUndefined();
  });

  it("sits by default in the middle of its last run: its home", () => {
    const { byId, unbundled, bundles } = scene();
    const link = byId.get("link-db4") as StyledNode;
    if (link.type !== "line") throw new Error("no link");
    const home = bundledLabelHome(unbundled.get("link-db4") as never, bundles);
    expect(home).toBe(link.labelT);
    // A line no bundle routes has none.
    expect(bundledLabelHome({ ...link, id: "other" } as never, bundles)).toBeNull();
  });

  it("is drawn where it was dragged on its own part, the free line's place kept", () => {
    const { byId } = scene((node) =>
      node.id === "link-db4"
        ? { ...node, labelT: 0.9, labelOffset: 40, bundleLabel: { t: 0.25, offset: -16 } }
        : node,
    );
    const link = byId.get("link-db4") as StyledNode;
    expect(link.type === "line" && [link.labelT, link.labelOffset]).toEqual([0.25, -16]);
    // Dragged along its own part, past where it leaves the trunk: clamped
    // to its start, never on the shared part.
    const own = linePath(link as never);
    const before = own[0] as Point;
    const placed = dragLabel(
      own,
      p(before.x + 200, before.y),
      p(before.x + 200, before.y),
      1,
      false,
    );
    expect(placed.t).toBe(0);
    const at = pointAlongPath(own, placed.t).point;
    expect(at).toEqual(before);
  });

  it("keeps its place along its own part when the blocks move", () => {
    const dragged = (node: Record<string, unknown>) =>
      node.id === "link-db4" ? { ...node, bundleLabel: { t: 0.25, offset: 0 } } : node;
    for (const dy of [0, 64, -128]) {
      const { byId } = scene((node) => withSource({}, dy)(dragged(node)));
      const link = byId.get("link-db4") as StyledNode;
      const own = linePath(link as never);
      // A quarter of the way along whatever its own part is now.
      const box = lineLabelBox(own, link.type === "line" ? link.labelT : 0, 0);
      const quarter = pointAlongPath(own, 0.25).point;
      expect(box.x + box.width / 2).toBeCloseTo(quarter.x, 5);
      expect(box.y).toBeCloseTo(quarter.y, 5);
    }
  });

  it("goes when the line leaves the bundle", () => {
    const doc = pageDoc(
      busFixture(true, "bus").map((node) =>
        node.id === "link-db4" ? { ...node, bundleLabel: { t: 0.25, offset: 0 } } : node,
      ) as never,
    );
    leaveBundle(doc, ["link-db4"]);
    const link = readNodes(doc).find((node) => node.id === "link-db4");
    expect(link?.type === "line" && link.bundleLabel).toBeUndefined();
  });
});

describe("a bundle's own words dragged", () => {
  it("read where they were put with the settings", () => {
    expect(parseBundle({ labelAt: { x: 10, y: -20, offset: 8 } })?.labelAt).toEqual({
      x: 10,
      y: -20,
      offset: 8,
    });
    expect(parseBundle({ labelAt: { x: 10 } })?.labelAt).toBeUndefined();
    expect(parseBundle({ labelAt: { x: 1, y: 2 } })?.labelAt).toEqual({ x: 1, y: 2, offset: 0 });
  });

  it("sit on the nearest stretch of the shared runs, clamped to it", () => {
    const auto: [Point, Point] = [p(0, 0), p(200, 0)];
    const down: [Point, Point] = [p(200, 0), p(200, 300)];
    const centre = p(-50, 0);
    expect(placedLabel(auto, [auto, down], centre, undefined)).toEqual({
      stretch: auto,
      t: 0.5,
      offset: 0,
    });
    // Relative to the block's centre: (190, 150) is on the way down.
    const placed = placedLabel(auto, [auto, down], centre, { x: 240, y: 150, offset: 12 });
    expect(placed.stretch).toBe(down);
    expect(placed.t).toBeCloseTo(0.5, 5);
    expect(placed.offset).toBe(12);
    // Past a stretch's end: its end.
    expect(nearestStretch([auto], p(400, 10)).t).toBe(1);
    expect(labelCentre(down, 0.5, 12)).toEqual(p(188, 150));
  });

  it("move along the trunk, onto another stretch, back to their place", () => {
    const { bundles } = scene(withSource({ label: "JDBC-шина" }));
    const label = (bundles.bundles.get(BUS_SOURCE) as Bundle).label;
    if (!label) throw new Error("no label");
    const [a, b] = label.auto;
    const middle = labelCentre(label.auto, 0.5, 0);
    // Near the middle: the automatic place.
    expect(dragBundleLabel(label, p(middle.x + 5, middle.y + 3), snap(middle), 1, false)).toBe(
      undefined,
    );
    // A quarter along: on the grid, stored relative to the block.
    const quarter = p(a.x + (b.x - a.x) * 0.25 + 3, a.y + 2);
    const at = dragBundleLabel(label, quarter, snap(quarter), 1, false);
    if (!at) throw new Error("not moved");
    expect(at.offset).toBe(0);
    expect(label.centre.x + at.x).toBe(snap(quarter).x);
    expect(label.centre.y + at.y).toBe(a.y);
    // Laid out there again, the stretch the same.
    const again = scene(withSource({ label: "JDBC-шина", labelAt: at }));
    const moved = (again.bundles.bundles.get(BUS_SOURCE) as Bundle).label;
    if (!moved) throw new Error("no label");
    const drawn = labelCentre(moved.stretch, moved.t, moved.offset);
    expect(drawn.x).toBeCloseTo(snap(quarter).x, 5);
    expect(drawn.y).toBeCloseTo(a.y, 5);
    // The words as a line's label there.
    const line = bundleLabelLine(
      again.bundles.bundles.get(BUS_SOURCE) as Bundle,
      again.byId.get("link-db1"),
    );
    expect(line?.type === "line" && line.labelT).toBeCloseTo(moved.t, 5);
    expect(moved.box.x + moved.box.width / 2).toBeCloseTo(drawn.x, 5);

    // Another stretch (the spine, upright): they go there.
    const other = label.stretches.find(
      (stretch) => stretch[0].x === stretch[1].x && Math.abs(stretch[0].y - stretch[1].y) > 64,
    );
    if (!other) throw new Error("no upright stretch");
    const there = labelCentre(other, 0.5, 0);
    const onOther = dragBundleLabel(label, there, snap(there), 1, false);
    if (!onOther) throw new Error("not moved");
    const laid = (
      scene(withSource({ label: "JDBC-шина", labelAt: onOther })).bundles.bundles.get(
        BUS_SOURCE,
      ) as Bundle
    ).label;
    expect(laid?.stretch).toEqual(other);
    // Beside it, past the snap: an offset.
    const beside = dragBundleLabel(
      label,
      p(quarter.x, a.y + 30),
      p(snap(quarter).x, a.y + 32),
      1,
      false,
    );
    expect(Math.abs(beside?.offset ?? 0)).toBe(32);
  });

  it("stay on the trunk when the block moves", () => {
    const { bundles } = scene(withSource({ label: "JDBC-шина" }));
    const label = (bundles.bundles.get(BUS_SOURCE) as Bundle).label;
    if (!label) throw new Error("no label");
    const [a, b] = label.auto;
    const quarter = p(a.x + (b.x - a.x) * 0.25, a.y);
    const at = dragBundleLabel(label, quarter, snap(quarter), 1, false);
    for (const dy of [32, -64]) {
      const moved = scene(withSource({ label: "JDBC-шина", labelAt: at }, dy));
      const bundle = moved.bundles.bundles.get(BUS_SOURCE) as Bundle;
      const laid = bundle.label;
      if (!laid) throw new Error("no label");
      // On one of the trunk's stretches (the words never leave the shared part).
      const drawn = labelCentre(laid.stretch, laid.t, laid.offset);
      expect(laid.stretches.some((s) => s === laid.stretch)).toBe(true);
      expect(nearestStretch(laid.stretches, drawn).distance).toBeLessThan(0.01);
    }
  });
});
