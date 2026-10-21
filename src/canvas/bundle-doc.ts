// Bundle edits on the page document (bundle.ts has the model): a line joins
// or leaves by its own `bundle` field, the block keeps the settings. Each
// edit is one transaction, and a bundle it leaves with fewer than two links
// is taken apart in it (doc.ts `tidyBundles`).
import * as Y from "yjs";
import { type BundleSettings, parseBundle, parseBundleRef } from "./bundle";
import { NODES, tidyBundles, writeNodeFields } from "./doc";

const nodesOf = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>(NODES);

// The lines join the bundle at `block` (each names it), which gets
// `settings`; the bundles they were in before are tidied.
export function gatherBundle(
  doc: Y.Doc,
  block: string,
  lines: readonly string[],
  settings: BundleSettings,
): void {
  const nodes = nodesOf(doc);
  doc.transact(() => {
    const left = new Set<string>();
    for (const id of lines) {
      const map = nodes.get(id);
      if (!(map instanceof Y.Map) || map.get("type") !== "line") continue;
      const before = parseBundleRef(map.get("bundle"));
      if (before && before !== block) left.add(before);
      if (before !== block) map.set("bundle", block);
    }
    writeNodeFields(doc, block, { bundle: settings });
    tidyBundles(doc, left);
  });
}

// «Вынуть из пучка»: the lines are their own again; a bundle left with one
// link is taken apart.
export function takeOutOfBundle(doc: Y.Doc, lines: readonly string[]): void {
  doc.transact(() => tidyBundles(doc, leaveBundle(doc, lines)));
}

// The lines leave their bundles, which are not tidied yet (a dragged link's
// end may still be dropped back on the trunk: the caller tidies when the
// gesture ends). Returns the blocks they left.
export function leaveBundle(doc: Y.Doc, lines: readonly string[]): Set<string> {
  const nodes = nodesOf(doc);
  const left = new Set<string>();
  doc.transact(() => {
    for (const id of lines) {
      const map = nodes.get(id);
      const before = map instanceof Y.Map ? parseBundleRef(map.get("bundle")) : null;
      if (!before || !(map instanceof Y.Map)) continue;
      left.add(before);
      map.delete("bundle");
      if (map.has("bundleFree")) map.delete("bundleFree");
    }
  });
  return left;
}

// «Разобрать пучок»: every line naming the block is its own again, and the
// block's settings go (whether its hint was closed stays).
export function dissolveBundle(doc: Y.Doc, block: string): void {
  const nodes = nodesOf(doc);
  doc.transact(() => {
    for (const map of nodes.values()) {
      if (map instanceof Y.Map && map.get("type") === "line" && map.get("bundle") === block) {
        map.delete("bundle");
        if (map.has("bundleFree")) map.delete("bundleFree");
      }
    }
    // With no links left, tidying takes the settings.
    tidyBundles(doc, new Set([block]));
  });
}

// The settings changed (the panel, the menu, the trunk's grip).
export function updateBundle(doc: Y.Doc, block: string, settings: BundleSettings): void {
  writeNodeFields(doc, block, { bundle: settings });
}

// The hint's ×: not offered for this block again (for everyone: it is in
// the page).
export function closeBundleHint(doc: Y.Doc, block: string): void {
  const map = nodesOf(doc).get(block);
  if (!(map instanceof Y.Map)) return;
  const stored = map.get("bundle");
  const settings = parseBundle(stored);
  writeNodeFields(doc, block, {
    bundle: settings
      ? { ...(stored as Record<string, unknown>), hintOff: true }
      : { hintOff: true },
  });
}

// «Вести по пучку»: the links follow their bundle's shared route again
// (`follow`), or keep their own route while staying in it.
export function followBundle(doc: Y.Doc, lines: readonly string[], follow: boolean): void {
  const nodes = nodesOf(doc);
  doc.transact(() => {
    for (const id of lines) {
      const map = nodes.get(id);
      if (!(map instanceof Y.Map) || !parseBundleRef(map.get("bundle"))) continue;
      if (follow) {
        if (map.has("bundleFree")) map.delete("bundleFree");
      } else if (map.get("bundleFree") !== true) {
        map.set("bundleFree", true);
      }
    }
  });
}
