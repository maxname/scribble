// What the canvas draws for a page's nodes (pure): references showing their
// blocks, connectors routed, the frame tree, bundled links on their shared
// routes, the drawing order and where lines cross. The editor derives it
// after every document change; it depends on the nodes alone.
import { type BundleResult, bundleRoutes } from "./bundle";
import { resolveConnectors } from "./connectors";
import type { StyledNode } from "./doc";
import { drawOrder, type FrameTree, frameTree } from "./frames";
import { type Gap, lineGaps } from "./jumps";
import { resolveRefs } from "./refs";

export interface Scene {
  // In drawing order (hit tests go backwards through it).
  nodes: StyledNode[];
  tree: FrameTree;
  bundles: BundleResult;
  // Where lines are broken for lines crossing over them.
  gaps: Map<string, Gap[]>;
}

// `read`: the nodes as stored, in z-order (readNodes).
export function deriveScene(read: readonly StyledNode[]): Scene {
  const routed = resolveConnectors(resolveRefs(read));
  const tree = frameTree(routed);
  // Bundled links take their shared routes.
  const bundles = bundleRoutes(routed, tree);
  const resolved = routed.map((node) => {
    const bundled = node.type === "line" ? bundles.lines.get(node.id) : undefined;
    return bundled && node.type === "line" ? { ...node, ...bundled } : node;
  });
  // Drawing order: each frame's content right after it.
  // Stickers lie on top of the diagram (and are hit first).
  const ordered = drawOrder(resolved, tree);
  const nodes = [
    ...ordered.filter((node) => node.type !== "sticker"),
    ...ordered.filter((node) => node.type === "sticker"),
  ];
  return { nodes, tree, bundles, gaps: lineGaps(nodes) };
}
