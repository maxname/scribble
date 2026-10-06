import { describe, expect, it } from "vitest";
import { safeReturnTo } from "./returnTo";

describe("safeReturnTo", () => {
  it("returns same-origin paths, including query and hash", () => {
    expect(safeReturnTo({ returnTo: "/projects/abc" })).toBe("/projects/abc");
    expect(safeReturnTo({ returnTo: "/projects/abc/members?x=1#top" })).toBe(
      "/projects/abc/members?x=1#top",
    );
  });

  it.each([
    undefined,
    null,
    "string-state",
    {},
    { returnTo: 42 },
    { returnTo: "" },
    { returnTo: "projects" },
    { returnTo: "//evil.example/x" },
    { returnTo: "/\\evil.example" },
    { returnTo: "https://evil.example" },
    { returnTo: "javascript:alert(1)" },
  ])("falls back to / for %j", (state) => {
    expect(safeReturnTo(state)).toBe("/");
  });
});
