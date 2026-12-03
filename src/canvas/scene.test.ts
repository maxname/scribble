import { seededRandom } from "@shared/testing";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { containerLayoutPatches } from "./container";
import {
  addNode,
  deleteNode,
  type NewNode,
  NodeReader,
  observeNodes,
  readNodes,
  type StyledNode,
  setOrder,
  updateNode,
  updateNodeStyle,
  writeNodeFields,
} from "./doc";
import { SIDES } from "./geometry";
import { LineCrossings } from "./jumps";
import { deriveScene } from "./scene";
import { randomScene } from "./testing";

const write = (doc: Y.Doc, node: StyledNode) => {
  const { id, style, text, ...rest } = node;
  addNode(doc, { ...rest, style, text } as NewNode, id);
};

describe("deriveScene", () => {
  it("is the same after every edit, read again only where it changed, as derived afresh", () => {
    for (const seed of [1, 2]) {
      const next = seededRandom(seed);
      const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
      const at = () => Math.round(next() * 75) * 16;
      const doc = new Y.Doc();
      doc.transact(() => {
        for (const node of randomScene(next, { shapes: 16, lines: 24, span: 1000 })) {
          write(doc, node);
        }
      });
      // As the editor does: one scene per transaction, read where it changed,
      // crossings tested again only where paths changed.
      const reader = new NodeReader(doc);
      const crossings = new LineCrossings();
      let scene = deriveScene(reader.read(), crossings);
      let scenes = 0;
      let crossed = 0;
      let bundled = 0;
      const stop = observeNodes(doc, (transaction) => {
        reader.forget(transaction);
        scene = deriveScene(reader.read(), crossings);
        scenes++;
      });
      const remote = new Y.Doc();
      Y.applyUpdate(remote, Y.encodeStateAsUpdate(doc));
      const undo = new Y.UndoManager([doc.getMap("nodes"), doc.getArray("order")]);
      let added = 0;
      for (let step = 0; step < 50; step++) {
        const nodes = readNodes(doc);
        const shapes = nodes.filter((node) => node.type !== "line");
        const lines = nodes.filter((node) => node.type === "line");
        const frames = shapes.filter((node) => node.type === "frame");
        const shape = pick(shapes);
        const line = lines.length > 0 ? pick(lines) : undefined;
        switch (Math.floor(next() * 13)) {
          case 0:
          case 1:
            updateNode(doc, shape.id, { x: shape.x + (next() < 0.5 ? 16 : -32), y: at() });
            break;
          case 2:
            write(doc, { ...shape, id: `new${added++}`, x: at(), y: at() });
            break;
          case 3:
            deleteNode(doc, shape.id);
            break;
          case 4:
            write(doc, {
              ...(line ?? (randomScene(next, { shapes: 1, lines: 1 })[1] as StyledNode)),
              id: `new${added++}`,
              startBinding: { nodeId: pick(shapes).id, side: null },
              endBinding: { nodeId: pick(shapes).id, side: pick([null, ...SIDES]) },
            } as StyledNode);
            break;
          case 5:
            if (line) deleteNode(doc, line.id);
            break;
          case 6:
            // Into a frame, or out onto the page.
            writeNodeFields(doc, shape.id, {
              parent: frames.length > 0 && next() < 0.7 ? pick(frames).id : null,
            });
            break;
          case 7:
            if (line) {
              updateNodeStyle(doc, line.id, {
                routing: line.style.routing === "orthogonal" ? "straight" : "orthogonal",
                strokeWidth: pick([1, 2, 3]),
              });
            }
            break;
          case 8:
            // A bundle's settings change, a link joins or leaves one.
            if (next() < 0.4) {
              writeNodeFields(doc, shape.id, {
                bundle: next() < 0.7 ? { mode: pick(["bus", "metro"]), groupBy: "contour" } : null,
              });
            } else if (line) {
              const ends = [line.startBinding?.nodeId, line.endBinding?.nodeId, shape.id];
              writeNodeFields(doc, line.id, { bundle: next() < 0.8 ? pick(ends) : null });
            }
            break;
          case 9:
            if (line) {
              updateNode(doc, line.id, {
                x2: at(),
                y2: at(),
                endBinding: next() < 0.5 ? null : { nodeId: shape.id, side: null },
              });
            }
            break;
          case 10: {
            // Someone else's move and z-order, then ours to them.
            Y.applyUpdate(remote, Y.encodeStateAsUpdate(doc));
            const theirs = pick(readNodes(remote).filter((node) => node.type !== "line"));
            remote.transact(() => {
              updateNode(remote, theirs.id, { x: at() });
              if (next() < 0.3) setOrder(remote, [...readNodes(remote).map((n) => n.id)].reverse());
            });
            Y.applyUpdate(doc, Y.encodeStateAsUpdate(remote));
            break;
          }
          case 11:
            // A line to the front or the back: crossings change sides.
            if (line) {
              const rest = nodes.map((node) => node.id).filter((id) => id !== line.id);
              setOrder(doc, next() < 0.5 ? [...rest, line.id] : [line.id, ...rest]);
            }
            break;
          default:
            if (next() < 0.25) undo.redo();
            else undo.undo();
        }
        const fresh = deriveScene(structuredClone(readNodes(doc)));
        expect(scene).toEqual(fresh);
        // In the same order too.
        expect([...scene.gaps]).toEqual([...fresh.gaps]);
        crossed += scene.gaps.size;
        bundled += scene.bundles.bundles.size;
      }
      expect(scenes).toBeGreaterThan(40);
      expect(crossed).toBeGreaterThan(50);
      expect(bundled).toBeGreaterThan(10);
      stop();
    }
    // A hundred random edits, each derived twice with its routes: seconds on
    // a slow machine.
  }, 20_000);
});

describe("containers in the scene", () => {
  it("are drawn as stored: one settling leaves a random page laid out, nothing moved", () => {
    let laidOut = 0;
    for (const seed of [3, 4, 5, 6, 7]) {
      const next = seededRandom(seed);
      const doc = new Y.Doc();
      doc.transact(() => {
        for (const node of randomScene(next, { shapes: 60, lines: 30, span: 1200 })) {
          write(doc, node);
        }
      });
      // The editor's settling (editor.ts settleLayouts), once.
      const first = deriveScene(readNodes(doc));
      const patches = containerLayoutPatches(first.nodes, first.tree);
      laidOut += patches.size;
      doc.transact(() => {
        for (const [id, patch] of patches) updateNode(doc, id, patch);
      });
      const read = readNodes(doc);
      const scene = deriveScene(read);
      expect(containerLayoutPatches(scene.nodes, scene.tree).size).toBe(0);
      for (const node of read) {
        if (node.type === "line") continue;
        const drawn = scene.nodes.find((other) => other.id === node.id);
        expect(drawn).toMatchObject({
          x: node.x,
          y: node.y,
          width: node.width,
          height: node.height,
        });
      }
    }
    // Some rows did have containers to lay out.
    expect(laidOut).toBeGreaterThan(0);
  });
});
