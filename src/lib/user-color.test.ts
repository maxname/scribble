import { describe, expect, it } from "vitest";
import { userColor } from "./user-color";

describe("userColor", () => {
  it("is stable per id and spreads ids over the palette", () => {
    expect(userColor("a1b2")).toEqual(userColor("a1b2"));
    const ids = Array.from({ length: 40 }, (_, i) => `user-${i}`);
    expect(new Set(ids.map((id) => userColor(id).solid)).size).toBeGreaterThan(4);
  });
});
