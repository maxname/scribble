import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { DocumentSizes } from "./document-size.ts";

const encoded = (doc: Y.Doc) => Y.encodeStateAsUpdate(doc).byteLength;

function setup() {
  const clock = { now: 0 };
  const sizes = new DocumentSizes({ now: () => clock.now, remeasureMs: 1000 });
  const doc = new Y.Doc();
  doc.getMap("nodes").set("a", "x".repeat(1000));
  return { clock, sizes, doc, nodes: doc.getMap("nodes") };
}

describe("DocumentSizes", () => {
  it("measures a document when first asked, then adds what is applied to it", () => {
    const { sizes, doc, nodes } = setup();
    expect(sizes.estimate(doc)).toBe(encoded(doc));

    nodes.set("b", "y".repeat(500));
    const after = sizes.estimate(doc);
    expect(after).toBeGreaterThan(1500);
    expect(after).toBeGreaterThanOrEqual(encoded(doc));
  });

  it("counts updates from elsewhere (another instance) as well", () => {
    const { sizes, doc } = setup();
    const before = sizes.estimate(doc);
    const remote = new Y.Doc();
    remote.getMap("nodes").set("r", "z".repeat(2000));
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(remote));
    expect(sizes.estimate(doc)).toBeGreaterThan(before + 2000);
  });

  it("overestimates after deletions until it is measured again, at most every so often", () => {
    const { clock, sizes, doc, nodes } = setup();
    const full = sizes.estimate(doc);
    nodes.delete("a");
    expect(sizes.estimate(doc)).toBeGreaterThan(full);
    // Too soon to measure again.
    expect(sizes.settle(doc)).toBeGreaterThan(full);

    clock.now += 1000;
    expect(sizes.settle(doc)).toBe(encoded(doc));
    expect(sizes.estimate(doc)).toBeLessThan(100);
  });

  it("takes the size of a stored state as exact", () => {
    const { sizes, doc, nodes } = setup();
    sizes.estimate(doc);
    nodes.delete("a");
    sizes.set(doc, encoded(doc));
    expect(sizes.estimate(doc)).toBe(encoded(doc));
  });
});
