// Values shared by key and counted by their users (pure). One no one uses
// any more is kept for reuse; once more than `spare` such are kept, the one
// unused longest is freed.
export class RefCache<T> {
  private readonly entries = new Map<string, { value: T; users: number }>();
  // Keys no one uses, unused longest first.
  private readonly idle = new Set<string>();
  private readonly spare: number;
  private readonly free: (value: T) => void;

  constructor(spare: number, free: (value: T) => void) {
    this.spare = spare;
    this.free = free;
  }

  // Values kept (used or not).
  get size(): number {
    return this.entries.size;
  }

  // The value for `key`, made by `create` when there is none, with one more
  // user.
  acquire(key: string, create: () => T): T {
    const entry = this.entries.get(key);
    if (entry) {
      entry.users++;
      this.idle.delete(key);
      return entry.value;
    }
    const value = create();
    this.entries.set(key, { value, users: 1 });
    return value;
  }

  // One user fewer for each key (a key twice: two), then frees what is
  // unused past `spare`.
  release(keys: Iterable<string>): void {
    for (const key of keys) {
      const entry = this.entries.get(key);
      if (!entry || entry.users === 0) continue;
      entry.users--;
      if (entry.users === 0) this.idle.add(key);
    }
    this.trim(this.spare);
  }

  // Frees the unused values but the `keep` used last.
  trim(keep = 0): void {
    for (const key of this.idle) {
      if (this.idle.size <= keep) break;
      this.idle.delete(key);
      const entry = this.entries.get(key);
      this.entries.delete(key);
      if (entry) this.free(entry.value);
    }
  }
}
