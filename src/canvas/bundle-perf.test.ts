// Guards against bundle work growing with the square of the page (what the
// hint, the panel and deleting once did on every emit and every node): the
// budgets are generous, but a pass over the page per block or per deleted
// node blows them.
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { BundleHints, bundleMembers, gatherTarget, looseLinks, NEW_BUNDLE } from "./bundle";
import { addNode, deleteNodes, type NewNode, readNodes, type StyledNode } from "./doc";
import { deriveScene } from "./scene";
import { DEFAULT_STYLE } from "./style";

const BLOCKS = 1500;

// 1500 blocks in rows of 40 and 1500 straight links between them, crossing
// one another; every tenth block has three links out, gathered in a bundle,
// many have three in.
function page(): StyledNode[] {
  const nodes: StyledNode[] = [];
  for (let i = 0; i < BLOCKS; i++) {
    nodes.push({
      id: `b${i}`,
      type: "rect",
      x: (i % 40) * 160,
      y: Math.floor(i / 40) * 128,
      width: 96,
      height: 48,
      style: DEFAULT_STYLE,
      text: `Блок ${i}`,
      ...(i % 10 === 0 && { bundle: NEW_BUNDLE }),
    } as StyledNode);
  }
  for (let i = 0; i < BLOCKS; i++) {
    const from = i % 10 < 3 ? i - (i % 10) : i;
    // The first 500 blocks take three links in each: crossing, offered the hint.
    const to = (i * 7 + 3) % 500;
    nodes.push({
      id: `l${i}`,
      type: "line",
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 0,
      // A bend far off: lines to one block cross on their way.
      points: [{ x: (i % 2) * 3200, y: (i % 3) * 1200 }],
      startBinding: { nodeId: `b${from}`, side: null },
      endBinding: { nodeId: `b${to === from ? (to + 1) % BLOCKS : to}`, side: null },
      style: DEFAULT_STYLE,
      text: "",
      ...(from % 10 === 0 && { bundle: `b${from}` }),
    } as StyledNode);
  }
  return nodes;
}

const time = (run: () => void) => {
  const start = performance.now();
  run();
  return performance.now() - start;
};

describe("bundles on a page of 3000 nodes", () => {
  it("are worked out once per scene, and what an emit asks again comes cheap", () => {
    const nodes = page();
    let scene = deriveScene(nodes);
    const hints = new BundleHints();
    // As the editor does once per derived scene.
    const once = () => {
      const loose = looseLinks(scene.nodes, scene.byId, scene.bundles.owners);
      return hints.candidates(loose, scene.byId, scene.bundles.bundles);
    };
    const first = time(() => {
      scene = deriveScene(nodes);
      once();
    });
    expect(first).toBeLessThan(4000);
    expect(once().length).toBeGreaterThan(0);
    // What emits ask (the hint's blocks, the panel's gathering), fifty times
    // over: from the cache, a pass each.
    const lines = scene.nodes.filter((node) => node.type === "line").slice(0, 3);
    const again = time(() => {
      for (let i = 0; i < 50; i++) {
        once();
        gatherTarget(lines, scene.bundles.bundles, scene.byId);
      }
    });
    expect(again).toBeLessThan(2000);
    expect(scene.bundles.bundles.size).toBeGreaterThan(0);
  });

  it("delete a third of the page at once within budget, tidying bundles once", () => {
    const doc = new Y.Doc();
    doc.transact(() => {
      for (const { id, style, text, ...rest } of page()) {
        addNode(doc, { ...rest, style, text } as NewNode, id);
      }
    });
    // Every third block of the first 1200 and the lines on them (as the
    // editor deletes a selection): about a thousand nodes, links of bundles
    // among them.
    const doomed = new Set<string>();
    for (let i = 0; i < 400; i++) doomed.add(`b${i * 3}`);
    for (const node of readNodes(doc)) {
      const ends = node.type === "line" ? [node.startBinding?.nodeId, node.endBinding?.nodeId] : [];
      if (ends.some((id) => doomed.has(id ?? ""))) doomed.add(node.id);
    }
    expect(doomed.size).toBeGreaterThan(900);
    expect(time(() => deleteNodes(doc, doomed))).toBeLessThan(1000);
    const left = readNodes(doc);
    expect(left).toHaveLength(2 * BLOCKS - doomed.size);
    // No bundle is left with one link.
    for (const links of bundleMembers(left).values()) expect(links.length).not.toBe(1);
  });
});
