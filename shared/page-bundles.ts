// The page conversion for edge bundles (src/canvas/bundle.ts has the model):
// a bundle's links were the block's — all the links on it (older pages) or
// the ones its `edgeIds` listed —, now each link names the block in its own
// `bundle` field and the block keeps only the settings. Registered in
// shared/page-schema.ts PAGE_MIGRATIONS as one step.
import type * as Y from "yjs";
import type { MigrationContext } from "./page-schema.ts";

// What a bundle gathers at (src/canvas/bundle.ts isBundleBlock).
const BLOCK_TYPES: ReadonlySet<unknown> = new Set(["rect", "ellipse", "triangle", "shape"]);

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const endOf = (binding: unknown): string | null => {
  const id = record(binding) ? binding.nodeId : null;
  return typeof id === "string" && id.length > 0 ? id : null;
};
const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

// A block's stored settings as the model has them: «tree» is the bus, the
// lists go, a closed hint (`bundleSuggestionDismissed` of the reviewed
// version) is `hintOff`; what is missing reads as older pages drew it.
function settingsOf(
  raw: Record<string, unknown>,
  autoCollect: boolean,
  hintOff: boolean,
): Record<string, unknown> {
  const offset = record(raw.offset) ? raw.offset : null;
  return {
    mode: raw.mode === "metro" ? "metro" : "bus",
    groupBy: raw.groupBy === "direction" ? "direction" : "contour",
    elbow: raw.elbow === "rounded" ? "rounded" : "sharp",
    radius: finite(raw.radius) ? Math.max(0, Math.min(80, raw.radius)) : 10,
    autoCollect,
    ...(offset && finite(offset.x) && finite(offset.y) && { offset: { x: offset.x, y: offset.y } }),
    ...(hintOff && { hintOff: true }),
  };
}

// Edge bundles onto their lines. For each block with bundle settings, in
// z-order (a line on two bundled blocks goes to the first): settings without
// a membership list (pages before the lists) take every line with an end on
// the block, and collect new ones automatically; with `edgeIds`, those lines
// still on the block. A block left with fewer than two is no bundle (its
// settings go; a closed hint stays). Pages converted already — some line
// names the block — keep their links. Deterministic and idempotent: the
// same page gives the same writes on every replica, and a second run finds
// nothing to do.
export function bundlesOntoLines({ list, write }: MigrationContext): void {
  const nodes = list();
  const lines = nodes.filter(([, node]) => node.get("type") === "line");
  // Lines already in a bundle, and the blocks they name.
  const claimed = new Set<string>();
  const named = new Set<unknown>();
  for (const [id, line] of lines) {
    const block = line.get("bundle");
    if (typeof block === "string" && block.length > 0) {
      claimed.add(id);
      named.add(block);
    }
  }
  for (const [id, node] of nodes) {
    if (!BLOCK_TYPES.has(node.get("type"))) continue;
    const raw = node.get("bundle");
    const dismissed = node.get("bundleSuggestionDismissed") === true;
    if (!record(raw)) {
      if (dismissed) write(id, { bundle: { hintOff: true }, bundleSuggestionDismissed: undefined });
      continue;
    }
    const hintOff = dismissed || raw.hintOff === true;
    // Only flags (a bundle taken apart, a hint closed): no bundle.
    if (raw.mode === undefined) {
      write(id, {
        bundle: hintOff ? { hintOff: true } : undefined,
        bundleSuggestionDismissed: undefined,
      });
      continue;
    }
    if (named.has(id)) {
      write(id, {
        bundle: settingsOf(raw, raw.autoCollect === true, hintOff),
        bundleSuggestionDismissed: undefined,
      });
      continue;
    }
    const listed = Array.isArray(raw.edgeIds)
      ? new Set(raw.edgeIds.filter((edge) => typeof edge === "string"))
      : null;
    const links = lines.flatMap(([lineId, line]: [string, Y.Map<unknown>]) => {
      const from = endOf(line.get("startBinding"));
      const to = endOf(line.get("endBinding"));
      const on = (from === id) !== (to === id);
      return on && !claimed.has(lineId) && (!listed || listed.has(lineId)) ? [lineId] : [];
    });
    if (links.length < 2) {
      write(id, {
        bundle: hintOff ? { hintOff: true } : undefined,
        bundleSuggestionDismissed: undefined,
      });
      continue;
    }
    for (const lineId of links) {
      claimed.add(lineId);
      write(lineId, { bundle: id });
    }
    write(id, {
      bundle: settingsOf(raw, listed ? raw.autoCollect === true : true, hintOff),
      bundleSuggestionDismissed: undefined,
    });
  }
}
