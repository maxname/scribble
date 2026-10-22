// Viewport culling (pure): which nodes can show on screen, so the canvas
// draws and updates only those.
import { type Box, type CanvasNode, linePath, nodeBounds } from "./geometry";
import { labelBelow } from "./shapes";
import { LINE_LABEL_WIDTH, lineLabelBox } from "./text";
import type { Camera } from "./viewport";

// Room round a node for what it draws past its box: shadow, stroke, a label
// under people/devices (up to a few lines), a line label's patch.
const BLEED = 24;
const LABEL_BELOW = 96;
const LINE_LABEL_HEIGHT = 120;

// Each node's extent, worked out once: nodes are never changed in place, and
// every redraw looks through all of them.
const extents = new WeakMap<object, Box>();

// The world box a node may draw into.
export function drawExtent(node: CanvasNode & { text?: string }): Box {
  let extent = extents.get(node);
  if (!extent) {
    extent = measureExtent(node);
    extents.set(node, extent);
  }
  return extent;
}

function measureExtent(node: CanvasNode & { text?: string }): Box {
  const box = nodeBounds(node);
  let { x, y } = box;
  let right = box.x + box.width;
  let bottom = box.y + box.height;
  if (node.type === "shape" && labelBelow(node.kind ?? "process")) {
    x -= LINE_LABEL_WIDTH / 2;
    right += LINE_LABEL_WIDTH / 2;
    bottom += LABEL_BELOW;
  }
  if (node.type === "line" && node.text) {
    const label = lineLabelBox(linePath(node), node.labelT, node.labelOffset);
    x = Math.min(x, label.x);
    right = Math.max(right, label.x + label.width);
    y = Math.min(y, label.y - LINE_LABEL_HEIGHT);
    bottom = Math.max(bottom, label.y + LINE_LABEL_HEIGHT);
  }
  return {
    x: x - BLEED,
    y: y - BLEED,
    width: right - x + 2 * BLEED,
    height: bottom - y + 2 * BLEED,
  };
}

// The world box on screen (a `width` × `height` view), widened by `margin`
// screen px on every side so what pans in is already drawn.
export function viewBox(camera: Camera, width: number, height: number, margin: number): Box {
  return {
    x: (-camera.x - margin) / camera.zoom,
    y: (-camera.y - margin) / camera.zoom,
    width: (width + 2 * margin) / camera.zoom,
    height: (height + 2 * margin) / camera.zoom,
  };
}

// Which views of nodes off screen to drop: a view hidden a while ago is
// cheap to show again, making it again is not (a zoom-out shows them all at
// once), but each holds its own Pixi objects. `hidden`: node id → when its
// view went off screen (ms), oldest first. Beyond the `keep` most recently
// hidden (in-use ones among them), those hidden longest go, at most `limit`
// at a time, once hidden for `minAge`; `wait`: ms until the next one is old
// enough, when the rest are too recent.
export function staleViews(
  hidden: ReadonlyMap<string, number>,
  now: number,
  options: { keep: number; minAge: number; limit: number; inUse: ReadonlySet<string> },
): { drop: string[]; wait: number | null } {
  const { keep, minAge, limit, inUse } = options;
  const wanted = Math.min(limit, hidden.size - keep);
  const drop: string[] = [];
  if (wanted <= 0) return { drop, wait: null };
  for (const [id, since] of hidden) {
    if (inUse.has(id)) continue;
    if (now - since < minAge) return { drop, wait: minAge - (now - since) };
    drop.push(id);
    if (drop.length >= wanted) break;
  }
  return { drop, wait: null };
}

export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}
