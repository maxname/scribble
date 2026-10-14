import { describe, expect, it, vi } from "vitest";
import { RefCache } from "./ref-cache";

function cache(spare: number) {
  const freed: string[] = [];
  const made = vi.fn((key: string) => ({ key }));
  const values = new RefCache<{ key: string }>(spare, (value) => freed.push(value.key));
  const take = (key: string) => values.acquire(key, () => made(key));
  return { values, freed, made, take };
}

describe("RefCache", () => {
  it("makes a value once and shares it", () => {
    const { values, made, take } = cache(2);
    const a = take("a");
    expect(take("a")).toBe(a);
    expect(made).toHaveBeenCalledOnce();
    expect(values.size).toBe(1);
  });

  it("keeps unused values for reuse up to the spare count, freeing the unused longest", () => {
    const { values, freed, made, take } = cache(2);
    for (const key of ["a", "b", "c", "d"]) take(key);
    values.release(["a"]);
    values.release(["b"]);
    expect(freed).toEqual([]);
    // Reused: no longer waiting to be freed.
    take("a");
    values.release(["c"]);
    values.release(["d"]);
    expect(freed).toEqual(["b"]);
    expect(values.size).toBe(3);
    take("c");
    expect(made).toHaveBeenCalledTimes(4);
    values.release(["a"]);
    expect(freed).toEqual(["b"]);
    take("e");
    values.release(["e", "c"]);
    expect(freed).toEqual(["b", "d", "a"]);
  });

  it("never frees a value in use", () => {
    const { values, freed, take } = cache(0);
    take("a");
    take("a");
    values.release(["a"]);
    expect(freed).toEqual([]);
    values.trim();
    expect(freed).toEqual([]);
    values.release(["a"]);
    expect(freed).toEqual(["a"]);
    expect(values.size).toBe(0);
  });

  it("counts a key given twice as two users", () => {
    const { values, freed, take } = cache(0);
    take("a");
    take("a");
    values.release(["a", "a"]);
    expect(freed).toEqual(["a"]);
  });

  it("ignores releases of unknown or unused keys", () => {
    const { values, freed, take } = cache(1);
    take("a");
    values.release(["a", "a", "ghost"]);
    take("a");
    values.release(["a"]);
    expect(freed).toEqual([]);
    expect(values.size).toBe(1);
  });

  it("frees every unused value on trim", () => {
    const { values, freed, take } = cache(10);
    take("a");
    take("b");
    take("c");
    values.release(["a", "c"]);
    values.trim();
    expect(freed).toEqual(["a", "c"]);
    expect(values.size).toBe(1);
  });
});
