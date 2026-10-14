// A uniform grid over boxes (pure): which of many boxes may meet a given
// one, without testing them all. Line crossings, route obstacles and
// routed segments look up their neighbours through it, so the work stays
// near what is looked at however big the page is.
//
// Boxes are kept by number (their index in the caller's list); a lookup
// gives every box sharing a cell with the asked one — a superset of those
// meeting it, the caller tests them exactly — in ascending order, each once,
// so callers that went through the whole list in order still do.

// Cells a box may cover before it is kept aside and returned by every
// lookup (a line across the page), so no box fills thousands of cells.
const MAX_CELLS = 64;
// Cell coordinates are clamped to this (both signs): far-off boxes share
// the edge cells, which keeps keys exact numbers and lookups supersets.
const LIMIT = 2 ** 20 - 1;

export class BoxGrid {
  private readonly size: number;
  private readonly cells = new Map<number, number[]>();
  // Boxes covering too many cells: returned by every lookup.
  private readonly wide: number[] = [];
  // Lookup stamps per id (each id once per lookup).
  private seen = new Int32Array(64);
  private stamp = 0;

  constructor(cellSize: number) {
    this.size = Math.max(1, cellSize);
  }

  private cell(v: number): number {
    const c = Math.floor(v / this.size);
    return c < -LIMIT ? -LIMIT : c > LIMIT ? LIMIT : c;
  }

  // Adds box `id` spanning x1..x2 × y1..y2 (ends included). Ids are small
  // non-negative integers.
  add(id: number, x1: number, y1: number, x2: number, y2: number): void {
    const cx1 = this.cell(x1);
    const cx2 = this.cell(x2);
    const cy1 = this.cell(y1);
    const cy2 = this.cell(y2);
    if (id >= this.seen.length) {
      const grown = new Int32Array(Math.max(id + 1, this.seen.length * 2));
      grown.set(this.seen);
      this.seen = grown;
    }
    if ((cx2 - cx1 + 1) * (cy2 - cy1 + 1) > MAX_CELLS) {
      this.wide.push(id);
      return;
    }
    for (let cx = cx1; cx <= cx2; cx++) {
      for (let cy = cy1; cy <= cy2; cy++) {
        const key = (cx + LIMIT) * 2 ** 21 + (cy + LIMIT);
        const list = this.cells.get(key);
        if (list) list.push(id);
        else this.cells.set(key, [id]);
      }
    }
  }

  // Ids of the boxes that may meet x1..x2 × y1..y2, ascending, each once.
  near(x1: number, y1: number, x2: number, y2: number): number[] {
    const out: number[] = [];
    const stamp = ++this.stamp;
    const take = (id: number) => {
      if (this.seen[id] !== stamp) {
        this.seen[id] = stamp;
        out.push(id);
      }
    };
    for (const id of this.wide) take(id);
    const cx1 = this.cell(x1);
    const cx2 = this.cell(x2);
    const cy1 = this.cell(y1);
    const cy2 = this.cell(y2);
    if ((cx2 - cx1 + 1) * (cy2 - cy1 + 1) > this.cells.size) {
      // Asked about more cells than there are: go through those there are.
      for (const [key, list] of this.cells) {
        const cx = Math.floor(key / 2 ** 21) - LIMIT;
        const cy = (key % 2 ** 21) - LIMIT;
        if (cx >= cx1 && cx <= cx2 && cy >= cy1 && cy <= cy2) {
          for (const id of list) take(id);
        }
      }
    } else {
      for (let cx = cx1; cx <= cx2; cx++) {
        for (let cy = cy1; cy <= cy2; cy++) {
          const list = this.cells.get((cx + LIMIT) * 2 ** 21 + (cy + LIMIT));
          if (list) for (const id of list) take(id);
        }
      }
    }
    return out.sort((a, b) => a - b);
  }
}
