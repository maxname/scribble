import * as Y from "yjs";

// How often a document whose size may be off is measured again at most
// (measuring encodes the whole document, as storing it does).
export const REMEASURE_MS = 10_000;

// The bytes of changes a document holds without having applied them: Yjs
// keeps an update whose causal dependencies are missing (structs after a gap
// in some client's clock, deletions of what it does not have) aside until
// they come, and emits no update event for it. Stored and sent along with the
// document (Y.encodeStateAsUpdate includes it). Yjs keeps them in its second
// update format, which is smaller (often by half): they are counted as they
// are stored, in the first — converted once for each new state of them.
export function pendingBytes(doc: Y.Doc): number {
  const { pendingStructs, pendingDs } = doc.store;
  return (
    (pendingStructs ? storedBytes(pendingStructs.update) : 0) +
    (pendingDs ? storedBytes(pendingDs) : 0)
  );
}

const storedSizes = new WeakMap<Uint8Array, number>();
function storedBytes(update: Uint8Array): number {
  let bytes = storedSizes.get(update);
  if (bytes === undefined) {
    bytes = Y.convertUpdateFormatV2ToV1(update).byteLength;
    storedSizes.set(update, bytes);
  }
  return bytes;
}

// Forgets what the document holds without having applied it; returns how
// many bytes that was. It is not part of the document yet (nobody sees it,
// no update was sent out for it) and the document's state vector never
// included it, so whoever made it sends it again with its next sync: a
// client when it reconnects, another instance when it answers this one's
// next sync step over Redis. Until then — for good, if that never comes —
// it is gone from here. On a server it only waits legitimately in a race (a
// change overtaking the one it builds on), briefly; held long or in bulk,
// it is a client's changes that will never apply.
export function dropPending(doc: Y.Doc): number {
  const bytes = pendingBytes(doc);
  doc.store.pendingStructs = null;
  doc.store.pendingDs = null;
  return bytes;
}

// The encoded size of what the document has applied, leaving out what waits
// (which pendingBytes counts as it is now, not as it was when measured).
function appliedBytes(doc: Y.Doc): number {
  const { pendingStructs, pendingDs } = doc.store;
  if (!pendingStructs && !pendingDs) return Y.encodeStateAsUpdate(doc).byteLength;
  doc.store.pendingStructs = null;
  doc.store.pendingDs = null;
  try {
    return Y.encodeStateAsUpdate(doc).byteLength;
  } finally {
    doc.store.pendingStructs = pendingStructs;
    doc.store.pendingDs = pendingDs;
  }
}

interface Size {
  // What the document has applied.
  bytes: number;
  // Measured (or stored) since the last update applied to it.
  exact: boolean;
  measuredAt: number;
}

// How much shared documents hold (encoded, as they are stored), without
// encoding them on every message: what they have applied — measured when
// first asked, then grown by every update applied to them, from this
// instance's clients and from other instances (Redis) alike, and set to the
// exact size whenever they are stored — plus what they hold without having
// applied it (pendingBytes), read as it is. Deletions shrink a document only
// when it is measured again, so in between this is an overestimate — as
// long as what a change grows it by beyond its update is added (add).
export class DocumentSizes {
  readonly #sizes = new WeakMap<Y.Doc, Size>();
  readonly #now: () => number;
  readonly #remeasureMs: number;

  constructor({ now = Date.now, remeasureMs = REMEASURE_MS } = {}) {
    this.#now = now;
    this.#remeasureMs = remeasureMs;
  }

  #follow(doc: Y.Doc, bytes: number): Size {
    const size = { bytes, exact: true, measuredAt: this.#now() };
    this.#sizes.set(doc, size);
    // Also when what waited is applied at last: it is counted here from then
    // on, and pendingBytes no longer counts it.
    doc.on("update", (update: Uint8Array) => {
      size.bytes += update.byteLength;
      size.exact = false;
    });
    return size;
  }

  #measure(doc: Y.Doc, size?: Size): Size {
    const bytes = appliedBytes(doc);
    if (!size) return this.#follow(doc, bytes);
    size.bytes = bytes;
    size.exact = true;
    size.measuredAt = this.#now();
    return size;
  }

  // What the document holds as far as known (measured the first time).
  estimate(doc: Y.Doc): number {
    return (this.#sizes.get(doc) ?? this.#measure(doc)).bytes + pendingBytes(doc);
  }

  // The same, measured again when updates came since the last measurement
  // and that is long enough ago.
  settle(doc: Y.Doc): number {
    const size = this.#sizes.get(doc);
    if (!size) return this.#measure(doc).bytes + pendingBytes(doc);
    if (!size.exact && this.#now() - size.measuredAt >= this.#remeasureMs) {
      this.#measure(doc, size);
    }
    return size.bytes + pendingBytes(doc);
  }

  // Growth applying a change brings that its update event does not show
  // (update-growth.ts: splits of what the document has, runs added to its
  // delete set): counted until the document is measured again.
  add(doc: Y.Doc, bytes: number): void {
    if (bytes <= 0) return;
    const size = this.#sizes.get(doc) ?? this.#measure(doc);
    size.bytes += bytes;
    size.exact = false;
  }

  // The exact size of the state just stored, which includes what waits.
  set(doc: Y.Doc, bytes: number): void {
    const applied = Math.max(0, bytes - pendingBytes(doc));
    const size = this.#sizes.get(doc);
    if (!size) {
      this.#follow(doc, applied);
      return;
    }
    size.bytes = applied;
    size.exact = true;
    size.measuredAt = this.#now();
  }
}
