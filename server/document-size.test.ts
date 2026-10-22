import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { DocumentSizes, dropPending, pendingBytes } from "./document-size.ts";

const encoded = (doc: Y.Doc) => Y.encodeStateAsUpdate(doc).byteLength;

// Changes of another client of which a document gets only the later ones:
// Yjs keeps those aside until the first comes, without an update event.
function waiting(size: number) {
  const other = new Y.Doc();
  const updates: Uint8Array[] = [];
  other.on("update", (update: Uint8Array) => updates.push(update));
  other.getMap("nodes").set("first", 1);
  other.getMap("nodes").set("later", "w".repeat(size));
  return { first: updates[0] as Uint8Array, later: updates[1] as Uint8Array };
}

// Deletions in another client's text the document never got (every other
// character, so each is a range of its own): they wait for that text.
function unknownDeletions(count: number): Uint8Array {
  const other = new Y.Doc();
  const text = other.getText("t");
  text.insert(0, "d".repeat(count * 2));
  let update: Uint8Array = new Uint8Array();
  other.on("update", (u: Uint8Array) => {
    update = u;
  });
  other.transact(() => {
    for (let i = 0; i < count; i++) text.delete(i, 1);
  });
  return update;
}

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

  it("counts changes that wait for missing ones, which no update event reports", () => {
    const { sizes, doc } = setup();
    const before = sizes.estimate(doc);
    Y.applyUpdate(doc, waiting(3000).later);
    expect(pendingBytes(doc)).toBeGreaterThan(3000);
    expect(sizes.estimate(doc)).toBe(before + pendingBytes(doc));
    // Measuring again does not lose them either.
    expect(sizes.settle(doc)).toBe(before + pendingBytes(doc));
  });

  it("counts deletions that wait for what they delete", () => {
    const { sizes, doc } = setup();
    const before = sizes.estimate(doc);
    Y.applyUpdate(doc, unknownDeletions(2000));
    expect(doc.store.pendingDs?.byteLength).toBeGreaterThan(2000);
    expect(sizes.estimate(doc)).toBe(before + pendingBytes(doc));
  });

  // Yjs keeps them in its second format, often half the size they are
  // stored at.
  it("counts what waits as it is stored", () => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, unknownDeletions(2000));
    const other = new Y.Doc();
    const updates: Uint8Array[] = [];
    other.on("update", (update: Uint8Array) => updates.push(update));
    other.getMap("nodes").set("first", 1);
    for (let i = 0; i < 200; i++) other.getArray("order").insert(0, [`id-${i}`]);
    for (const update of updates.slice(1)) Y.applyUpdate(doc, update);
    const empty = encoded(new Y.Doc());
    expect(pendingBytes(doc)).toBeGreaterThanOrEqual(encoded(doc) - empty - 16);
  });

  it("adds growth a change brings that its update does not show, until measured again", () => {
    const { clock, sizes, doc } = setup();
    const before = sizes.estimate(doc);
    sizes.add(doc, 500);
    expect(sizes.estimate(doc)).toBe(before + 500);
    clock.now += 1000;
    expect(sizes.settle(doc)).toBe(encoded(doc));
  });

  it("counts what waited once when it is applied at last", () => {
    const { clock, sizes, doc } = setup();
    const { first, later } = waiting(3000);
    Y.applyUpdate(doc, later);
    // Measured while it waits: not counted twice.
    clock.now += 1000;
    sizes.settle(doc);
    expect(sizes.estimate(doc)).toBeLessThan(encoded(doc) + 100);

    Y.applyUpdate(doc, first);
    expect(pendingBytes(doc)).toBe(0);
    expect(doc.getMap("nodes").get("later")).toHaveLength(3000);
    expect(sizes.estimate(doc)).toBeGreaterThanOrEqual(encoded(doc));
    expect(sizes.estimate(doc)).toBeLessThan(encoded(doc) + 200);
  });

  it("takes a stored state, which holds what waits, without counting that twice", () => {
    const { sizes, doc } = setup();
    Y.applyUpdate(doc, waiting(3000).later);
    sizes.set(doc, encoded(doc));
    expect(Math.abs(sizes.estimate(doc) - encoded(doc))).toBeLessThan(20);
  });

  it("drops what waits, and it is not counted any more", () => {
    const { sizes, doc } = setup();
    const before = sizes.estimate(doc);
    Y.applyUpdate(doc, waiting(3000).later);
    Y.applyUpdate(doc, unknownDeletions(100));
    const held = pendingBytes(doc);
    expect(dropPending(doc)).toBe(held);
    expect(pendingBytes(doc)).toBe(0);
    expect(doc.store.pendingStructs).toBeNull();
    expect(doc.store.pendingDs).toBeNull();
    expect(sizes.estimate(doc)).toBe(before);
    expect(encoded(doc)).toBe(before);
  });
});
