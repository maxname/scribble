import { placeBeside } from "@/canvas/clipboard";
import type { NewNode, StyledNode } from "@/canvas/doc";
import { type Box, nodeBounds, type Point } from "@/canvas/geometry";
import { DEFAULT_STYLE, FRAME_STYLE } from "@/canvas/style";

const PAD = 32;
const TOP = 48;
const intersects = (a: Box, b: Box) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

// Stable in the preview and the saved result. The frame and diagram are one
// agent edit, so the same rollback removes both of them.
export function resultFrameId(diagramId: string): string {
  return `${diagramId.slice(0, 85)}:agent-frame`;
}

export function resultFrame(
  diagramId: string,
  box: Box,
  name: string,
  nodes: readonly StyledNode[],
): { id: string; node: NewNode & { type: "frame" }; origin: Point } {
  const id = resultFrameId(diagramId);
  const frame: StyledNode & { type: "frame" } = {
    id,
    type: "frame",
    x: box.x - PAD,
    y: box.y - TOP,
    width: box.width + PAD * 2,
    height: box.height + TOP + PAD,
    text: name,
    agentCreated: true,
    style: { ...DEFAULT_STYLE, ...FRAME_STYLE },
  };
  const obstacles = nodes.filter((node) => node.type !== "line" && !node.parent).map(nodeBounds);
  const placed = obstacles.some((obstacle) => intersects(frame, obstacle))
    ? placeBeside([frame], obstacles)[0]
    : null;
  const at = placed && placed.type !== "line" ? { x: placed.x, y: placed.y } : frame;
  const { id: _id, ...node } = { ...frame, ...at };
  return { id, node, origin: { x: at.x + PAD, y: at.y + TOP } };
}
