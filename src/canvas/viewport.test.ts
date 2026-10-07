import { describe, expect, it } from "vitest";
import {
  type Camera,
  MAX_ZOOM,
  MIN_ZOOM,
  panBy,
  screenToWorld,
  wheelZoomFactor,
  worldToScreen,
  zoomAt,
} from "./viewport";

const camera: Camera = { x: 100, y: 50, zoom: 2 };

describe("viewport", () => {
  it("converts between screen and world coordinates", () => {
    expect(screenToWorld(camera, { x: 140, y: 90 })).toEqual({ x: 20, y: 20 });
    expect(worldToScreen(camera, { x: 20, y: 20 })).toEqual({ x: 140, y: 90 });
  });

  it("pans in screen pixels", () => {
    expect(panBy(camera, -10, 5)).toEqual({ x: 90, y: 55, zoom: 2 });
  });

  it("keeps the point under the cursor fixed while zooming", () => {
    const anchor = { x: 300, y: 200 };
    const before = screenToWorld(camera, anchor);
    const next = zoomAt(camera, anchor, 1.5);
    expect(next.zoom).toBe(3);
    const after = screenToWorld(next, anchor);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it("clamps zoom", () => {
    expect(zoomAt(camera, { x: 0, y: 0 }, 100).zoom).toBe(MAX_ZOOM);
    expect(zoomAt(camera, { x: 0, y: 0 }, 0.0001).zoom).toBe(MIN_ZOOM);
  });

  it("maps wheel deltas to zoom factors (up = in)", () => {
    expect(wheelZoomFactor(-100)).toBeGreaterThan(1);
    expect(wheelZoomFactor(100)).toBeLessThan(1);
    expect(wheelZoomFactor(0)).toBe(1);
  });
});
