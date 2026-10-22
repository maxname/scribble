import * as Y from "yjs";

// How much applying a Yjs update can change a document's size as it is
// stored (Y.encodeStateAsUpdate), read from the update and the document
// before it is applied, so that a change can be refused first. An update's
// size is not that: Yjs encodes a document larger after changes that split
// a run of it — a text's every other character deleted, about twenty bytes
// per character, ten times the deletion — and deleting something adds a
// range to the document's delete set. What it bounds, following Yjs
// (13.6: Item.integrate/getMissing, readAndApplyDeleteSet, splitItem,
// ContentType.delete/gc, tryGcDeleteSet, cleanupYTextAfterTransaction):
//
// - the update's own structs: at most its size (they are stored as the
//   update has them; a client's header once);
// - splits: Yjs splits an item where a change starts or ends inside it — a
//   new item's origin (getItemCleanEnd) or right origin (getItemCleanStart),
//   a deleted range's start and end (not in what is deleted already) — at
//   most once per place. The right part is a new struct: its info, its
//   origin (the left part's last id), the right origin it copies and its
//   content's length (strings: a broken surrogate pair becomes two
//   replacement characters, two bytes more);
// - the delete set: everything deleted is stored as runs of deleted structs
//   per client, `clock len`; each deleted range, each item deleted with a
//   type or by a change (a map key set again, a parent deleted, a
//   ContentDeleted or GC struct, formatting a text cleans up) adds at most
//   one run, merged runs keep within the client's clocks;
// - what waits for missing changes: deletions past what the document has
//   are kept aside (pending), as the update has them;
// - what is freed, a lower bound: what the update certainly deletes —
//   ranges of what the document has — and garbage-collects (Y.Doc's `gc`):
//   a whole item's content (ContentDeleted then), and the items of a type
//   deleted with it, whole (GC structs then).
//
// So applying the update makes the stored document at most `adds - frees`
// bytes larger — less, or smaller, when it is.

export interface UpdateGrowth {
  // At most this many bytes more, what is freed left out.
  adds: number;
  // At least this many bytes freed.
  frees: number;
  // The part of `adds` the document's update event does not show: the
  // splits of what it has and the runs added to its delete set
  // (DocumentSizes adds it to its estimate).
  unseen: number;
  // The clocks the update's structs reach (each client's end).
  clocks: Map<number, number>;
}

// What cannot be read cannot be bounded (Yjs may apply part of it): it is
// refused, the client starts over (src/collab/refusal.ts).
const unbounded = (): UpdateGrowth => ({
  adds: Number.POSITIVE_INFINITY,
  frees: 0,
  unseen: 0,
  clocks: new Map(),
});

// A split's bytes besides its ids and length: a broken surrogate pair (two
// more) and the client's struct count (one more).
const SPLIT_SLACK = 3;
// A client's entry in the delete set: its count, and that count growing.
const CLIENT_SLACK = 2;
// The document's client counts (structs, delete set) growing.
const DOCUMENT_SLACK = 4;
// What waits merged anew (an update in Yjs' second format: its headers).
const PENDING_SLACK = 32;

// The bytes lib0 writes an unsigned var int in.
export function varUintBytes(value: number): number {
  let bytes = 1;
  for (let rest = value; rest >= 128; rest = Math.floor(rest / 128)) bytes += 1;
  return bytes;
}

// Measures what Yjs writes (one encoder for many, its bytes counted as they
// are written, started anew past a megabyte).
function sizer(): (write: (encoder: Y.UpdateEncoderV1) => void) => number {
  let encoder = new Y.UpdateEncoderV1();
  const written = () => {
    const { cpos, bufs } = encoder.restEncoder;
    let bytes = cpos;
    for (const buf of bufs) bytes += buf.byteLength;
    return bytes;
  };
  return (write) => {
    if (written() > 1 << 20) encoder = new Y.UpdateEncoderV1();
    const before = written();
    write(encoder);
    return written() - before;
  };
}

// Ranges by client, to tell quickly whether one overlaps a span: in order
// of their starts, with the furthest end so far.
function rangeIndex(sources: Array<Map<number, Array<{ clock: number; len: number }>>>) {
  const index = new Map<number, { starts: number[]; ends: number[] }>();
  const byClient = new Map<number, Array<{ clock: number; end: number }>>();
  for (const source of sources) {
    for (const [client, list] of source) {
      const all = byClient.get(client) ?? [];
      for (const { clock, len } of list) all.push({ clock, end: clock + len });
      byClient.set(client, all);
    }
  }
  for (const [client, all] of byClient) {
    all.sort((a, b) => a.clock - b.clock);
    let furthest = 0;
    index.set(client, {
      starts: all.map((range) => range.clock),
      ends: all.map((range) => {
        furthest = Math.max(furthest, range.end);
        return furthest;
      }),
    });
  }
  return (client: number, clock: number, length: number): boolean => {
    const known = index.get(client);
    if (!known) return false;
    // The last range starting before the span ends.
    let low = 0;
    let high = known.starts.length - 1;
    let last = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if ((known.starts[middle] as number) < clock + length) {
        last = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    return last >= 0 && (known.ends[last] as number) > clock;
  };
}

type Struct = Y.Item | Y.GC;
// A shared type, as a document holds it.
type Type = NonNullable<ReturnType<Y.Doc["share"]["get"]>>;
// Where a new item goes (its parent and key, as Yjs finds them), "gc" when
// Yjs integrates it as a GC struct, "unknown" when it waits for what it
// refers to.
type Parent = Type | Y.Item | string;
type Place = { parent: Parent; sub: string | null } | "gc" | "unknown";

export function updateGrowth(doc: Y.Doc, update: Uint8Array): UpdateGrowth {
  try {
    return growth(doc, update, Y.decodeUpdate(update));
  } catch {
    return unbounded();
  }
}

function growth(
  doc: Y.Doc,
  update: Uint8Array,
  message: ReturnType<typeof Y.decodeUpdate>,
): UpdateGrowth {
  const { store } = doc;
  const state = (client: number) => Y.getState(store, client);

  const clocks = new Map<number, number>();
  for (const struct of message.structs) {
    if (struct instanceof Y.Skip) continue;
    const { client, clock } = struct.id;
    clocks.set(client, Math.max(clocks.get(client) ?? 0, clock + struct.length));
  }

  // The update's structs, and what waits when the update may let it in (Yjs
  // tries it again once a client's missing clock is there), by client in
  // clock order; what the document has whole is skipped, as Yjs skips it.
  const fresh = new Map<number, Struct[]>();
  const addFresh = (structs: Array<Struct | Y.Skip>) => {
    let list: Struct[] = [];
    let of = Number.NaN;
    for (const struct of structs) {
      if (struct instanceof Y.Skip) continue;
      const { client, clock } = struct.id;
      if (clock + struct.length <= state(client)) continue;
      if (client !== of) {
        of = client;
        list = fresh.get(client) ?? [];
        fresh.set(client, list);
      }
      list.push(struct);
    }
  };
  addFresh(message.structs);
  const pending = store.pendingStructs;
  if (
    pending &&
    [...pending.missing].some(([client, clock]) => (clocks.get(client) ?? 0) > clock)
  ) {
    addFresh(Y.decodeUpdateV2(pending.update).structs);
  }
  let freshCount = 0;
  for (const list of fresh.values()) {
    list.sort((a, b) => a.id.clock - b.id.clock);
    freshCount += list.length;
  }
  const finalState = (client: number) => {
    const last = fresh.get(client)?.at(-1);
    return Math.max(state(client), last ? last.id.clock + last.length : 0);
  };

  // The struct `clock` is in: the document's (when it has the clock), else
  // a new one.
  const find = (client: number, clock: number): Struct | null => {
    if (clock < state(client)) {
      const structs = store.clients.get(client) as Struct[];
      return structs[Y.findIndexSS(structs, clock)] as Struct;
    }
    const list = fresh.get(client);
    if (!list) return null;
    let low = 0;
    let high = list.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const struct = list[middle] as Struct;
      if (clock < struct.id.clock) high = middle - 1;
      else if (clock >= struct.id.clock + struct.length) low = middle + 1;
      else return struct;
    }
    return null;
  };

  let splitBytes = 0;
  const cut = new Map<number, Set<number>>();
  // Yjs splits the item `clock` falls inside of (a GC struct never; for a
  // deletion, not one deleted already), once.
  const split = (client: number, clock: number, deletion: boolean) => {
    const item = find(client, clock);
    if (!(item instanceof Y.Item) || item.id.clock === clock) return;
    if (deletion && clock < state(client) && item.deleted) return;
    const done = cut.get(client) ?? new Set<number>();
    if (done.has(clock)) return;
    done.add(clock);
    cut.set(client, done);
    const right = item.rightOrigin;
    const length = item.content instanceof Y.ContentString ? 3 * item.length : item.length;
    splitBytes +=
      1 +
      varUintBytes(client) +
      varUintBytes(clock - 1) +
      (right ? varUintBytes(right.client) + varUintBytes(right.clock) : 0) +
      varUintBytes(length) +
      SPLIT_SLACK;
  };

  let runBytes = 0;
  const runClients = new Set<number>();
  // One more run of deleted structs (or one grown) for the client.
  const run = (client: number, clock: number) => {
    runBytes += varUintBytes(clock) + varUintBytes(finalState(client));
    runClients.add(client);
  };

  // The update's own deleted ranges (a run each, below).
  const inOwnRanges = rangeIndex([message.ds.clients]);
  const measure = sizer();
  let frees = 0;
  // The document's items the update deletes (or may), each counted once.
  const deleted = new Set<Y.Item>();
  // Texts whose formatting Yjs may clean up after the update.
  const texts = new Set<Y.Text>();
  const formatted = new Set<Y.Text>();

  // A type deleted with its item: what it holds is deleted too, and, when
  // the item is garbage-collected, replaced with GC structs.
  const deleteContent = (top: Type, collected: boolean) => {
    const types = [top];
    for (let type = types.pop(); type; type = types.pop()) {
      const visit = (child: Y.Item) => {
        if (child.deleted || deleted.has(child)) return;
        deleted.add(child);
        const { client, clock } = child.id;
        // In a range of the update: in that range's run.
        if (!inOwnRanges(client, clock, child.length)) run(client, clock);
        if (collected) {
          const bytes = measure((encoder) => child.write(encoder, 0));
          frees += Math.max(0, bytes - 1 - varUintBytes(child.length));
        }
        if (child.content instanceof Y.ContentType) types.push(child.content.type);
      };
      for (let child = type._start; child !== null; child = child.right) visit(child);
      // A key's earlier values are deleted already.
      for (const child of type._map.values()) visit(child);
    }
  };

  // An item of the document the update deletes (`certain`) or may delete.
  const deleteItem = (item: Y.Item, certain: boolean, whole: boolean) => {
    if (item.deleted || deleted.has(item)) return;
    deleted.add(item);
    const collected = certain && doc.gc && !item.keep && doc.gcFilter(item);
    if (whole && collected) {
      const bytes = measure((encoder) => item.content.write(encoder, 0));
      frees += Math.max(0, bytes - varUintBytes(item.length));
    }
    if (item.content instanceof Y.ContentType) deleteContent(item.content.type, collected);
    if (item.parent instanceof Y.Text) texts.add(item.parent);
  };

  // A deleted range: what the document has of it is deleted now (certainly,
  // for the update's own ranges), the rest with the new structs it reaches,
  // or it waits.
  let pendingGrowth = 0;
  const pendingClients = new Set<number>();
  const removeRange = (client: number, clock: number, end: number, own: boolean) => {
    if (end <= clock) return;
    split(client, clock, true);
    split(client, end, true);
    const known = state(client);
    let removes = false;
    if (clock < known) {
      const structs = store.clients.get(client) as Struct[];
      for (let i = Y.findIndexSS(structs, clock); i < structs.length; i++) {
        const struct = structs[i] as Struct;
        if (struct.id.clock >= end) break;
        if (struct.deleted || !(struct instanceof Y.Item)) continue;
        removes = true;
        const whole = struct.id.clock >= clock && struct.id.clock + struct.length <= end;
        deleteItem(struct, own, whole);
      }
    }
    if (end > known) {
      if (fresh.has(client)) removes = true;
      if (own) {
        const from = Math.max(clock, known);
        pendingGrowth += varUintBytes(from) + varUintBytes(end - from);
        pendingClients.add(client);
      }
    }
    if (removes) run(client, clock);
  };

  for (const [client, ranges] of message.ds.clients) {
    for (const { clock, len } of ranges) removeRange(client, clock, clock + len, true);
  }
  // Deletions that wait are tried again with every update: they apply when
  // new structs reach them.
  let pendingRanges = new Map<number, Array<{ clock: number; len: number }>>();
  if (store.pendingDs) {
    pendingRanges = Y.decodeUpdateV2(store.pendingDs).ds.clients;
    for (const [client, ranges] of pendingRanges) {
      if (!fresh.has(client)) continue;
      for (const { clock, len } of ranges) removeRange(client, clock, clock + len, false);
    }
  }

  // Whether a new item is deleted by a range of the update (or one waiting).
  const inRanges = rangeIndex([message.ds.clients, pendingRanges]);

  // New items' places, as Yjs finds them: the parent written in the item,
  // else the one of the item at its origin (or right origin).
  const places = new Map<Y.Item, Place>();
  const parentOf = (parent: unknown): Parent | "gc" | "unknown" => {
    if (typeof parent === "string") return doc.share.get(parent) ?? parent;
    const id = parent as Y.ID;
    const struct = find(id.client, id.clock);
    if (!struct) return "unknown";
    if (!(struct instanceof Y.Item) || !(struct.content instanceof Y.ContentType)) return "gc";
    return id.clock < state(id.client) ? struct.content.type : struct;
  };
  const placeOf = (start: Y.Item): Place => {
    const memo = places.get(start);
    if (memo) return memo;
    // Following new items (a cycle, longer than all of them: it never goes in).
    const chain: Y.Item[] = [];
    let place: Place = "unknown";
    for (let item: Y.Item | null = start; item && chain.length <= freshCount; ) {
      const known = places.get(item);
      if (known) {
        place = known;
        break;
      }
      chain.push(item);
      if (item.parent !== null) {
        const parent = parentOf(item.parent);
        place = parent === "gc" || parent === "unknown" ? parent : { parent, sub: item.parentSub };
        break;
      }
      const { origin, rightOrigin } = item;
      const left = origin && find(origin.client, origin.clock);
      const right = rightOrigin && find(rightOrigin.client, rightOrigin.clock);
      if (left instanceof Y.GC || right instanceof Y.GC) {
        place = "gc";
        break;
      }
      const id = left ? origin : right ? rightOrigin : null;
      const neighbour = (left || right) as Y.Item | null;
      if (!id || !neighbour) break;
      if (id.clock < state(id.client)) {
        place = {
          parent: neighbour.parent as Type,
          sub: neighbour.parentSub,
        };
        break;
      }
      item = neighbour;
    }
    for (const item of chain) places.set(item, place);
    return place;
  };

  // How many new items go to each parent's key.
  const keys = new Map<Parent, Map<string, number>>();
  for (const list of fresh.values()) {
    for (const struct of list) {
      if (!(struct instanceof Y.Item)) continue;
      const place = placeOf(struct);
      if (typeof place !== "object" || place.sub === null) continue;
      const byKey = keys.get(place.parent) ?? new Map<string, number>();
      byKey.set(place.sub, (byKey.get(place.sub) ?? 0) + 1);
      keys.set(place.parent, byKey);
    }
  }
  // A key set again: its value in the document may be deleted (or the new
  // one, when it is not the last).
  for (const [parent, byKey] of keys) {
    if (typeof parent === "string" || parent instanceof Y.Item) continue;
    for (const key of byKey.keys()) {
      const current = parent._map.get(key);
      if (current && !current.deleted && !deleted.has(current)) {
        run(current.id.client, current.id.clock);
        deleteItem(current, false, false);
      }
    }
  }
  const occupied = (parent: Parent, key: string) =>
    (keys.get(parent)?.get(key) ?? 0) > 1 ||
    (typeof parent !== "string" && !(parent instanceof Y.Item) && parent._map.has(key));

  // Whether a new item may end up deleted: its content deleted, integrated
  // as GC, a key set again, deleted by a range, or its parent deleted (or
  // possibly).
  const gone = new Map<Y.Item, boolean>();
  const isGone = (start: Y.Item): boolean => {
    const memo = gone.get(start);
    if (memo !== undefined) return memo;
    const chain: Y.Item[] = [];
    let result = false;
    for (let item: Y.Item | null = start; item; ) {
      const known = gone.get(item);
      if (known !== undefined) {
        result = known;
        break;
      }
      // A cycle of parents: it never goes in.
      if (chain.length > freshCount) {
        result = true;
        break;
      }
      chain.push(item);
      const place = placeOf(item);
      if (
        item.content instanceof Y.ContentDeleted ||
        typeof place !== "object" ||
        (place.sub !== null && occupied(place.parent, place.sub)) ||
        inRanges(item.id.client, item.id.clock, item.length)
      ) {
        result = true;
        break;
      }
      const { parent } = place;
      if (typeof parent === "string") break;
      if (parent instanceof Y.Item) {
        item = parent;
        continue;
      }
      const owner = parent._item;
      result = owner !== null && (owner.deleted || deleted.has(owner));
      break;
    }
    for (const item of chain) gone.set(item, result);
    return result;
  };

  for (const [client, list] of fresh) {
    for (const struct of list) {
      const known = state(client) - struct.id.clock;
      const clock = struct.id.clock + Math.max(0, known);
      // A GC struct is a deleted one.
      if (!(struct instanceof Y.Item)) {
        run(client, clock);
        continue;
      }
      const item = struct;
      // Known in part: its origin becomes the client's last struct, whole.
      if (item.origin && known <= 0) split(item.origin.client, item.origin.clock + 1, false);
      if (item.rightOrigin) split(item.rightOrigin.client, item.rightOrigin.clock, false);
      const format = item.content instanceof Y.ContentFormat;
      if (format || isGone(item)) run(client, clock);
      const place = placeOf(item);
      if (typeof place === "object" && place.parent instanceof Y.Text) {
        texts.add(place.parent);
        if (format) formatted.add(place.parent);
      }
    }
  }

  // A text with formatting changed by another client's update: Yjs deletes
  // the formatting marks it no longer needs (any of them).
  for (const text of texts) {
    if (!text._hasFormatting && !formatted.has(text)) continue;
    for (let item = text._start; item !== null; item = item.right) {
      if (item.deleted || deleted.has(item) || !(item.content instanceof Y.ContentFormat)) continue;
      deleted.add(item);
      run(item.id.client, item.id.clock);
    }
  }

  if (runClients.size > 0) {
    for (const client of runClients) runBytes += varUintBytes(client) + CLIENT_SLACK;
  }
  if (pendingClients.size > 0) {
    for (const client of pendingClients) pendingGrowth += varUintBytes(client) + CLIENT_SLACK;
    pendingGrowth += PENDING_SLACK;
  }
  const unseen = splitBytes + runBytes;
  const structs = message.structs.length > 0 ? update.byteLength : 0;
  const any = structs + unseen + pendingGrowth > 0;
  return {
    adds: structs + unseen + pendingGrowth + (any ? DOCUMENT_SLACK : 0),
    frees,
    unseen: unseen + (any ? DOCUMENT_SLACK : 0),
    clocks,
  };
}
