// What the canvas draws for a page's nodes (pure): references showing their
// blocks, connectors routed, the frame tree, bundled links on their shared
// routes, the drawing order and where lines cross. The editor derives it
// after every document change; it depends on the nodes alone.
import { type BundleResult, bundleRoutes, bundleStrokeWidth } from "./bundle";
import { resolveConnectors } from "./connectors";
import { containerLayoutPatches } from "./container";
import type { StyledNode } from "./doc";
import { drawOrder, type FrameTree, frameTree } from "./frames";
import { type Gap, LineCrossings } from "./jumps";
import { resolveRefs } from "./refs";

export interface Scene {
  // In drawing order (hit tests go backwards through it).
  nodes: StyledNode[];
  tree: FrameTree;
  bundles: BundleResult;
  // Where lines are broken for lines crossing over them.
  gaps: Map<string, readonly Gap[]>;
}

// `read`: the nodes as stored, in z-order (readNodes). `crossings`: kept
// from the last derivation (the editor's), so only lines whose paths changed
// are tested for crossings again — the scene is the same as without.
export function deriveScene(
  read: readonly StyledNode[],
  crossings: LineCrossings = new LineCrossings(),
  external: readonly StyledNode[] = [],
  components: ReadonlyMap<string, StyledNode> = new Map(),
): Scene {
  const layout = containerLayoutPatches(read, frameTree(read));
  const laidOut = read.map((node) => {
    const patch = layout.get(node.id);
    return patch ? ({ ...node, ...patch } as StyledNode) : node;
  });
  const routed = resolveConnectors(resolveRefs(laidOut, external, components));
  const tree = frameTree(routed);
  // Bundled links take their shared routes.
  const bundles = bundleRoutes(routed, tree);
  const busWidths = new Map(
    routed
      .filter((node) => node.type !== "line" && node.bundle?.mode === "tree")
      .map((node) => [node.id, bundleStrokeWidth(routed, node.id)]),
  );
  const resolved = routed.map((node) => {
    const bundled = node.type === "line" ? bundles.lines.get(node.id) : undefined;
    return bundled && node.type === "line"
      ? {
          ...node,
          ...bundled,
          style: {
            ...node.style,
            routing: "orthogonal" as const,
            radius: bundles.radii.get(node.id) ?? 0,
            ...(!bundles.casing.has(node.id) && {
              strokeWidth:
                busWidths.get(bundles.owners.get(node.id) ?? "") ?? node.style.strokeWidth,
            }),
          },
        }
      : node;
  });
  // Drawing order: each frame's content right after it.
  // Stickers lie on top of the diagram (and are hit first).
  const ordered = drawOrder(resolved, tree);
  const nodes = [
    ...ordered.filter((node) => node.type !== "sticker"),
    ...ordered.filter((node) => node.type === "sticker"),
  ];
  return { nodes, tree, bundles, gaps: crossings.gaps(nodes) };
}
