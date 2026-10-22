import { uuidV5 } from "@shared/uuid-v5";
import { placeBeside } from "@/canvas/clipboard";
import type { NewNode, StyledNode } from "@/canvas/doc";
import { type Box, nodeBounds, type Point } from "@/canvas/geometry";
import { DEFAULT_STYLE, FRAME_STYLE } from "@/canvas/style";

// The sheet a diagram the agent adds without a frame goes on (src/agent/
// edits.ts): a new top-level frame round it, clear of the sheets there.

const PAD = 32;
const TOP = 48;
const intersects = (a: Box, b: Box) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

// The namespace of result frames' ids.
const RESULT_FRAMES = "3f6d1a52-8c4e-5b7a-9d2f-6e1b0c4a8f37";

// A diagram's result frame's id: the same in the preview and the saved
// result (the frame and the diagram are one edit, so one rollback removes
// both), and unlike the diagram's from its first character — the agent sees
// ids cut to 8 characters (server/agent/page-text.ts `shortIds`), and two
// sharing those would both be shown whole.
export function resultFrameId(diagramId: string): string {
  return uuidV5(diagramId, RESULT_FRAMES);
}

// The frame round a diagram of `box`, named `name`: where the diagram was
// asked for, or beside the sheets there when it would cover one; `origin`
// is where the diagram goes in it.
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
