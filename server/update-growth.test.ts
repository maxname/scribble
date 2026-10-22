import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { pendingBytes } from "./document-size.ts";
import { updateGrowth, varUintBytes } from "./update-growth.ts";

const stored = (doc: Y.Doc) => Y.encodeStateAsUpdate(doc).byteLength;

// Applies an update to the server's copy and checks the bound against what
// the copy, as stored, really became; returns the bound.
function apply(server: Y.Doc, update: Uint8Array) {
  const growth = updateGrowth(server, update);
  const before = stored(server);
  const pendingBefore = pendingBytes(server);
  let emitted = 0;
  const listen = (u: Uint8Array) => {
    emitted += u.byteLength;
  };
  server.on("update", listen);
  Y.applyUpdate(server, update);
  server.off("update", listen);
  const grew = stored(server) - before;
  expect(growth.frees).toBeGreaterThanOrEqual(0);
  expect(growth.unseen).toBeGreaterThanOrEqual(0);
  expect(growth.adds).toBeGreaterThanOrEqual(growth.unseen);
  expect(grew).toBeLessThanOrEqual(growth.adds - growth.frees);
  // DocumentSizes: what the update event shows, plus `unseen`, plus what
  // waits (read as it is) covers the growth.
  expect(grew).toBeLessThanOrEqual(emitted + growth.unseen + pendingBytes(server) - pendingBefore);
  return { growth, grew };
}

// What a change to a client's copy sends.
function change(doc: Y.Doc, edit: () => void): Uint8Array {
  const before = Y.encodeStateVector(doc);
  doc.transact(edit);
  return Y.encodeStateAsUpdate(doc, before);
}

function copyOf(doc: Y.Doc, options?: { gc?: boolean; clientID?: number }): Y.Doc {
  const copy = new Y.Doc({ gc: options?.gc ?? true });
  if (options?.clientID !== undefined) copy.clientID = options.clientID;
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
}

// An update split as a client that crafts its own may send it: its structs
// without the deletions that go with them, and those deletions alone.
function parts(update: Uint8Array): { structs: Uint8Array; deletions: Uint8Array } {
  const { structs, ds } = Y.decodeUpdate(update);
  const encoder = new Y.UpdateEncoderV1();
  const byClient = new Map<number, Array<Y.Item | Y.GC | Y.Skip>>();
  for (const struct of structs) {
    byClient.set(struct.id.client, [...(byClient.get(struct.id.client) ?? []), struct]);
  }
  encoder.writeLen(byClient.size);
  for (const [client, list] of byClient) {
    encoder.writeLen(list.length);
    encoder.writeClient(client);
    encoder.writeLen((list[0] as Y.Item).id.clock);
    for (const struct of list) struct.write(encoder, 0);
  }
  encoder.writeLen(0);
  const ranges: Array<[number, number, number]> = [];
  for (const [client, list] of ds.clients) {
    for (const { clock, len } of list) ranges.push([client, clock, len]);
  }
  return { structs: encoder.toUint8Array(), deletions: deletion(ranges) };
}

// An update that only deletes these ranges ([client, clock, length]).
function deletion(ranges: Array<[number, number, number]>): Uint8Array {
  const encoder = new Y.UpdateEncoderV1();
  const byClient = new Map<number, Array<[number, number]>>();
  for (const [client, clock, len] of ranges) {
    byClient.set(client, [...(byClient.get(client) ?? []), [clock, len]]);
  }
  encoder.writeLen(0);
  encoder.writeLen(byClient.size);
  for (const [client, list] of byClient) {
    encoder.writeLen(client);
    encoder.writeLen(list.length);
    for (const [clock, len] of list) {
      encoder.writeLen(clock);
      encoder.writeLen(len);
    }
  }
  return encoder.toUint8Array();
}

describe("updateGrowth", () => {
  it("counts the var ints lib0 writes", () => {
    for (const value of [0, 127, 128, 16_383, 16_384, 2 ** 32 - 1, 2 ** 53 - 1]) {
      const encoder = new Y.UpdateEncoderV1();
      encoder.writeLen(value);
      expect(varUintBytes(value)).toBe(encoder.toUint8Array().byteLength);
    }
  });

  // The audit's probe (round 3 follow-up): a text's every other character
  // deleted grows it about ten times the deletion.
  it("bounds deletions that split runs, every other character of a text", () => {
    const client = new Y.Doc();
    client.getText("t").insert(0, "d".repeat(6000));
    const server = copyOf(client);
    const deletes = change(client, () => {
      for (let i = 0; i < 3000; i++) client.getText("t").delete(i, 1);
    });
    const { growth, grew } = apply(server, deletes);
    expect(grew).toBeGreaterThan(6 * deletes.byteLength);
    expect(growth.frees).toBe(0);
    expect(growth.adds).toBeLessThan(2 * grew);
  });

  it("frees more than it adds for elements deleted from a page", () => {
    const client = new Y.Doc();
    const nodes = client.getMap<Y.Map<unknown>>("nodes");
    const order = client.getArray<string>("order");
    client.transact(() => {
      for (let i = 0; i < 50; i++) {
        const node = new Y.Map<unknown>();
        for (let f = 0; f < 20; f++) node.set(`field${f}`, `value of ${f}`);
        nodes.set(`n${i}`, node);
      }
      order.push(Array.from({ length: 50 }, (_, i) => `n${i}`));
    });
    // Moved by another client: values of another client's.
    const other = copyOf(client);
    Y.applyUpdate(
      client,
      change(other, () => other.getMap<Y.Map<unknown>>("nodes").get("n20")?.set("x", 100)),
    );
    const server = copyOf(client);
    const deletes = change(client, () => {
      for (const i of [20, 21, 35]) nodes.delete(`n${i}`);
      order.delete(35, 1);
      order.delete(20, 2);
    });
    const { growth, grew } = apply(server, deletes);
    expect(grew).toBeLessThan(0);
    expect(growth.adds - growth.frees).toBeLessThan(0);
  });

  it("frees a deleted value's content, about as much as the document shrinks", () => {
    const client = new Y.Doc();
    client.getMap("nodes").set("old", "o".repeat(5000));
    client.getMap("nodes").set("kept", 1);
    const server = copyOf(client);
    const { growth, grew } = apply(
      server,
      change(client, () => client.getMap("nodes").delete("old")),
    );
    expect(grew).toBeLessThan(-4900);
    expect(growth.adds - growth.frees).toBeGreaterThan(grew - 32);
  });

  it("adds nothing for deletions the document has already", () => {
    const client = new Y.Doc();
    client.getText("t").insert(0, "abcdef");
    client.getText("t").delete(1, 2);
    client.getMap("m").set("a", 1);
    client.getMap("m").delete("a");
    const server = copyOf(client);
    // A reconnecting client's sync step carries its whole delete set.
    const again = Y.encodeStateAsUpdate(client, Y.encodeStateVector(server));
    expect(updateGrowth(server, again).adds).toBe(0);
    expect(updateGrowth(server, Y.encodeStateAsUpdate(new Y.Doc())).adds).toBe(0);
  });

  it("bounds insertions inside another client's runs", () => {
    const owner = new Y.Doc();
    owner.getText("t").insert(0, "x".repeat(2000));
    const server = copyOf(owner);
    const editor = copyOf(owner);
    apply(
      server,
      change(editor, () => {
        for (let i = 1999; i > 0; i -= 2) editor.getText("t").insert(i, "y");
      }),
    );
  });

  it("bounds a type deleted with what other clients put in it", () => {
    for (const gc of [true, false]) {
      const owner = new Y.Doc();
      owner.getMap("nodes").set("box", new Y.Map());
      const server = copyOf(owner, { gc });
      for (let c = 0; c < 30; c++) {
        const other = copyOf(server);
        Y.applyUpdate(
          server,
          change(other, () => (other.getMap("nodes").get("box") as Y.Map<unknown>).set(`k${c}`, c)),
        );
      }
      // Only the type's item: what it holds the server deletes with it.
      const box = server.getMap("nodes")._map.get("box") as Y.Item;
      const { growth } = apply(server, deletion([[box.id.client, box.id.clock, 1]]));
      expect(growth.frees > 0).toBe(gc);
    }
  });

  it("bounds what a change deletes without saying so: deleted content, GC structs", () => {
    // Types created and deleted between items that stay: deleted items and
    // garbage-collected content in the client's state, without the deletions.
    const client = new Y.Doc();
    const list = client.getArray<unknown>("order");
    client.transact(() => {
      for (let i = 0; i < 100; i++) list.push([Y.Array.from([i, i + 1]), "s"]);
    });
    client.transact(() => {
      for (let i = 0; i < 100; i++) list.delete(i, 1);
    });
    const server = new Y.Doc({ gc: false });
    apply(server, parts(Y.encodeStateAsUpdate(client)).structs);
  });

  it("bounds GC structs a client sends between the items it keeps", () => {
    // What one client put in another's type, garbage-collected with it,
    // between what it put elsewhere.
    const owner = new Y.Doc();
    owner.getMap("nodes").set("x", new Y.Array());
    const client = copyOf(owner);
    client.transact(() => {
      const x = client.getMap("nodes").get("x") as Y.Array<number>;
      for (let i = 0; i < 100; i++) {
        x.push([i]);
        client.getArray("order").push([i]);
      }
    });
    client.getMap("nodes").delete("x");
    const server = copyOf(owner, { gc: false });
    apply(server, parts(Y.encodeStateAsUpdate(client, Y.encodeStateVector(server))).structs);
  });

  it("bounds what waited and goes in with a change", () => {
    const owner = new Y.Doc();
    owner.getText("t").insert(0, "x".repeat(2000));
    const server = copyOf(owner);
    const editor = copyOf(owner);
    const first = change(editor, () => editor.getText("t").insert(0, "a"));
    const later = change(editor, () => {
      for (let i = 2000; i > 1; i -= 2) editor.getText("t").insert(i, "y");
    });
    apply(server, later);
    expect(pendingBytes(server)).toBeGreaterThan(0);
    // The splits of what waited count with the change that lets it in.
    const { growth } = apply(server, first);
    expect(growth.unseen).toBeGreaterThan(first.byteLength * 100);
  });

  it("bounds a key set again by another client at the same time", () => {
    for (const [first, second] of [
      [10, 20],
      [20, 10],
    ] as const) {
      const base = new Y.Doc();
      base.clientID = first;
      for (let i = 0; i < 200; i++) base.getMap("m").set(`k${i}`, i);
      const server = copyOf(base, { gc: false });
      const other = new Y.Doc();
      other.clientID = second;
      const concurrent = change(other, () => {
        for (let i = 0; i < 200; i++) other.getMap("m").set(`k${i}`, -i);
      });
      apply(server, concurrent);
    }
  });

  it("bounds the formatting Yjs cleans up in a text another client changed", () => {
    const owner = new Y.Doc();
    const box = new Y.Map<Y.Text>();
    owner.getMap("nodes").set("box", box);
    const text = new Y.Text("x".repeat(200));
    box.set("t", text);
    const server = copyOf(owner, { gc: false });
    const a = copyOf(owner);
    const b = copyOf(owner);
    const formatEach = (doc: Y.Doc) =>
      change(doc, () => {
        const t = (doc.getMap("nodes").get("box") as Y.Map<Y.Text>).get("t") as Y.Text;
        for (let i = 0; i < 200; i += 2) t.format(i, 1, { bold: true });
      });
    const fromA = formatEach(a);
    const fromB = formatEach(b);
    apply(server, fromA);
    const formats = () => {
      let count = 0;
      const t = (server.getMap("nodes").get("box") as Y.Map<Y.Text>).get("t") as Y.Text;
      for (let item = t._start; item; item = item.right) {
        if (!item.deleted && item.content instanceof Y.ContentFormat) count += 1;
      }
      return count;
    };
    const before = formats();
    apply(server, fromB);
    // The same formatting twice: Yjs deletes the marks it does not need.
    expect(formats()).toBeLessThan(before + 200);
  });

  it("bounds deletions of what the document does not have yet: they wait", () => {
    const other = new Y.Doc();
    other.getText("t").insert(0, "w".repeat(100));
    const server = new Y.Doc();
    const ranges: Array<[number, number, number]> = [];
    for (let i = 0; i < 50; i++) ranges.push([other.clientID, 2 * i, 1]);
    const { growth } = apply(server, deletion(ranges));
    expect(pendingBytes(server)).toBeGreaterThan(0);
    expect(growth.adds).toBeGreaterThanOrEqual(pendingBytes(server));
    // Then what they wait for: both apply.
    apply(server, Y.encodeStateAsUpdate(other));
  });

  it("reads the clocks a change reaches", () => {
    const client = new Y.Doc();
    const server = new Y.Doc();
    const first = change(client, () => client.getMap("nodes").set("a", 1));
    expect(updateGrowth(server, first).clocks).toEqual(new Map([[client.clientID, 1]]));
    Y.applyUpdate(server, first);
    const second = change(client, () => client.getMap("nodes").set("b", "x".repeat(10)));
    expect(updateGrowth(server, second).clocks).toEqual(new Map([[client.clientID, 2]]));
    const deletes = change(client, () => client.getMap("nodes").delete("a"));
    expect(updateGrowth(server, deletes).clocks).toEqual(new Map());
  });

  it("refuses to bound what it cannot read", () => {
    expect(updateGrowth(new Y.Doc(), new Uint8Array([1, 2, 3])).adds).toBe(
      Number.POSITIVE_INFINITY,
    );
  });
});

// A seeded generator (mulberry32), so a failure repeats.
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Clients editing their own copies concurrently — texts with formatting,
// maps, arrays, types inside types —, their changes reaching the server in
// any order, alone, as a whole state (with what they garbage-collected), or
// split (structs without their deletions, then perhaps the deletions).
describe("updateGrowth against clients editing concurrently", () => {
  for (let seed = 1; seed <= 24; seed++) {
    it(`holds for every change the server applies (seed ${seed})`, () => {
      const next = random(seed);
      const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T;
      const server = new Y.Doc({ gc: seed % 2 === 0 });
      const clients = Array.from({ length: 4 }, () => new Y.Doc());
      const outbox = clients.map(() => [] as Uint8Array[]);
      for (const [i, client] of clients.entries()) {
        client.on("update", (update: Uint8Array, origin: unknown) => {
          if (origin !== "sync") outbox[i]?.push(update);
        });
      }
      const words = ["a", "bc", "def", "😀", "ghij", "k"];
      const deliver = (update: Uint8Array) => {
        if (next() < 0.6) {
          apply(server, update);
          return;
        }
        const { structs, deletions } = parts(update);
        apply(server, structs);
        if (next() < 0.5) apply(server, deletions);
      };

      const edit = (client: Y.Doc) => {
        const root = client.getMap<unknown>("nodes");
        const text = client.getText("text");
        const list = client.getArray<unknown>("order");
        const types = [...root.values()].filter(
          (value): value is Y.Map<unknown> | Y.Text | Y.Array<unknown> =>
            value instanceof Y.AbstractType,
        );
        const target = types.length > 0 && next() < 0.6 ? pick(types) : null;
        const op = Math.floor(next() * 10);
        if (target instanceof Y.Text || (!target && op < 3)) {
          const t = target instanceof Y.Text ? target : text;
          const at = Math.floor(next() * (t.length + 1));
          if (op < 4 || t.length === 0) {
            t.insert(at, pick(words), next() < 0.3 ? { bold: next() < 0.5 } : undefined);
          } else if (op < 7) {
            const from = Math.min(at, t.length - 1);
            t.delete(from, Math.min(1 + Math.floor(next() * 4), t.length - from));
          } else {
            t.format(Math.min(at, t.length - 1), 1 + Math.floor(next() * 3), {
              italic: next() < 0.5 ? true : null,
            });
          }
        } else if (target instanceof Y.Array || (!target && op < 6)) {
          const a = target instanceof Y.Array ? target : list;
          if (a.length === 0 || next() < 0.5) {
            a.insert(Math.floor(next() * (a.length + 1)), [pick(words), pick(words)]);
          } else {
            a.delete(Math.floor(next() * a.length), 1);
          }
        } else {
          const m = target instanceof Y.Map ? target : root;
          const key = pick(["p", "q", "r", "s", "t"]);
          const what = next();
          if (what < 0.3 && m.has(key)) m.delete(key);
          else if (what < 0.5 && m === root) m.set(key, new Y.Map());
          else if (what < 0.6 && m === root) m.set(key, new Y.Text(pick(words)));
          else if (what < 0.7 && m === root) m.set(key, Y.Array.from([pick(words)]));
          else m.set(key, pick(words));
        }
      };

      for (let round = 0; round < 80; round++) {
        const i = Math.floor(next() * clients.length);
        const client = clients[i] as Y.Doc;
        const box = outbox[i] as Uint8Array[];
        const action = next();
        if (action < 0.6) {
          client.transact(() => {
            for (let n = 1 + Math.floor(next() * 3); n > 0; n--) edit(client);
          });
        } else if (action < 0.8 && box.length > 0) {
          // One of its changes, not necessarily the first: the later ones wait.
          deliver(box.splice(Math.floor(next() * box.length), 1)[0] as Uint8Array);
        } else if (action < 0.9) {
          // A reconnect: what the server lacks, as a whole state.
          deliver(Y.encodeStateAsUpdate(client, Y.encodeStateVector(server)));
          box.length = 0;
        } else {
          // It hears from the server.
          Y.applyUpdate(client, Y.encodeStateAsUpdate(server, Y.encodeStateVector(client)), "sync");
        }
      }
    });
  }
});
