// What the canvas draws for a page's nodes (pure): references showing their
// blocks, connectors routed, the frame tree, bundled links on their shared
// routes, the drawing order and where lines cross. The editor derives it
// after every document change; it depends on the nodes alone.
import {
  type BundleResult,
  bundledLine,
  bundleRoutes,
  crossingGroup,
  crossingLines,
} from "./bundle";
import { type ComponentIndex, resolveComponents } from "./components";
import { resolveConnectors } from "./connectors";
import type { StyledNode } from "./doc";
import { drawOrder, type FrameTree, frameTree } from "./frames";
import { type Gap, LineCrossings } from "./jumps";
import { resolveRefs } from "./refs";

const NO_COMPONENTS: ComponentIndex = new Map();

export interface Scene {
  // In drawing order (hit tests go backwards through it).
  nodes: StyledNode[];
  // The same nodes by id.
  byId: Map<string, StyledNode>;
  tree: FrameTree;
  bundles: BundleResult;
  // Bundled links as they are without their bundle (connectors resolved):
  // what is copied, moved and written back — a bundle's route, width and
  // elbows are its own, never the line's.
  unbundled: Map<string, StyledNode>;
  // Where lines are broken for lines crossing over them — a bus's shared
  // runs too, by trunkLineId(block, index).
  gaps: Map<string, readonly Gap[]>;
}

// `read`: the nodes as stored, in z-order (readNodes). `crossings`: kept
// from the last derivation (the editor's), so only lines whose paths changed
// are tested for crossings again — the scene is the same as without.
// `components`: the project's, which instances show (components.ts).
export function deriveScene(
  read: readonly StyledNode[],
  crossings: LineCrossings = new LineCrossings(),
  components: ComponentIndex = NO_COMPONENTS,
): Scene {
  // Containers' layouts are stored as laid out (container.ts): drawn as they
  // are. Instances first: a reference to one shows what it shows.
  const routed = resolveConnectors(resolveRefs(resolveComponents(read, components)));
  const tree = frameTree(routed);
  // Bundled links take their shared routes.
  const bundles = bundleRoutes(routed, tree);
  const unbundled = new Map<string, StyledNode>();
  const resolved = routed.map((node) => {
    if (node.type !== "line" || !bundles.owners.has(node.id)) return node;
    unbundled.set(node.id, node);
    return bundledLine(node, bundles);
  });
  // Drawing order: each frame's content right after it.
  // Stickers lie on top of the diagram (and are hit first).
  const ordered = drawOrder(resolved, tree);
  const nodes = [
    ...ordered.filter((node) => node.type !== "sticker"),
    ...ordered.filter((node) => node.type === "sticker"),
  ];
  return {
    nodes,
    byId: new Map(nodes.map((node) => [node.id, node])),
    tree,
    bundles,
    unbundled,
    // A bus's shared runs cross lines as lines do (bundle.ts crossingLines).
    gaps: crossings.gaps(crossingLines(nodes, bundles), crossingGroup(bundles)),
  };
}
