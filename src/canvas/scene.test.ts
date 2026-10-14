import { seededRandom } from "@shared/testing";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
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
      // As the editor does: one scene per transaction, read where it changed.
      const reader = new NodeReader(doc);
      let scene = deriveScene(reader.read());
      let scenes = 0;
      const stop = observeNodes(doc, (transaction) => {
        reader.forget(transaction.changedParentTypes.keys());
        scene = deriveScene(reader.read());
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
        switch (Math.floor(next() * 12)) {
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
            writeNodeFields(doc, shape.id, {
              bundle: next() < 0.6 ? { mode: pick(["tree", "metro"]), groupBy: "contour" } : null,
            });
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
          default:
            undo.undo();
        }
        expect(scene).toEqual(deriveScene(structuredClone(readNodes(doc))));
      }
      expect(scenes).toBeGreaterThan(40);
      stop();
    }
  });
});
