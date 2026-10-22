import * as Y from "yjs";

// How often a document whose size may be off is measured again at most
// (measuring encodes the whole document, as storing it does).
export const REMEASURE_MS = 10_000;

interface Size {
  bytes: number;
  // Measured (or stored) since the last update applied to it.
  exact: boolean;
  measuredAt: number;
}

// How big shared documents are encoded (what is stored), without encoding
// them on every message: measured when first asked, then grown by every
// update applied to them — from this instance's clients and from other
// instances (Redis) alike — and set to the exact size whenever they are
// stored. Deletions shrink a document only when it is measured again, so in
// between this is an overestimate.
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
    doc.on("update", (update: Uint8Array) => {
      size.bytes += update.byteLength;
      size.exact = false;
    });
    return size;
  }

  #measure(doc: Y.Doc, size?: Size): Size {
    const bytes = Y.encodeStateAsUpdate(doc).byteLength;
    if (!size) return this.#follow(doc, bytes);
    size.bytes = bytes;
    size.exact = true;
    size.measuredAt = this.#now();
    return size;
  }

  // The size as far as known (measured the first time).
  estimate(doc: Y.Doc): number {
    return (this.#sizes.get(doc) ?? this.#measure(doc)).bytes;
  }

  // The size measured again when updates came since the last measurement and
  // that is long enough ago; else the estimate.
  settle(doc: Y.Doc): number {
    const size = this.#sizes.get(doc);
    if (!size) return this.#measure(doc).bytes;
    if (!size.exact && this.#now() - size.measuredAt >= this.#remeasureMs) {
      this.#measure(doc, size);
    }
    return size.bytes;
  }

  // The exact size, e.g. of the state just stored.
  set(doc: Y.Doc, bytes: number): void {
    const size = this.#sizes.get(doc);
    if (!size) {
      this.#follow(doc, bytes);
      return;
    }
    size.bytes = bytes;
    size.exact = true;
    size.measuredAt = this.#now();
  }
}
