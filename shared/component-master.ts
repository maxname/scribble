// A project component's master (stage 12): the first block of its
// `component:<id>` document as plain node JSON. The server derives it
// whenever it stores the document (server/index.ts, as a page's thumbnail)
// and lists it with the component, so a page draws its instances from the
// list alone — no other document is opened while a page is.
import type { MigrationContext } from "./page-schema.ts";
import type { RawNode } from "./preview.ts";

// The node types a component (and an instance) may be.
export const COMPONENT_TYPES: ReadonlySet<string> = new Set([
  "rect",
  "ellipse",
  "triangle",
  "shape",
]);

// What a master is cut down to: one node's JSON is small, but a pasted
// label could still make the list heavy.
export const MAX_MASTER_BYTES = 64 * 1024;

// The master of a component document's nodes (in z-order): its first block,
// or null when it holds none (empty, or over MAX_MASTER_BYTES).
export function componentMaster(nodes: readonly RawNode[]): RawNode | null {
  const block = nodes.find((node) => COMPONENT_TYPES.has(String(node.type)));
  if (!block) return null;
  return JSON.stringify(block).length <= MAX_MASTER_BYTES ? block : null;
}

// Page schema step 8 (shared/page-schema.ts), «components are instances
// again»: converts nothing. It marks the pages that may hold instances
// written by this version (`componentRef` with the master's fields cached
// beside it), so step 4 — which strips `componentRef` from older pages —
// never runs on them, and older clients open them read-only.
export function componentsAreInstances(_context: MigrationContext): void {}
