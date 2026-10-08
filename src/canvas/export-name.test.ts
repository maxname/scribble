import { describe, expect, it } from "vitest";
import { pngFileName } from "./export-name";

describe("pngFileName", () => {
  it("uses the page name", () => {
    expect(pngFileName("Страница 1")).toBe("Страница 1.png");
  });

  it("drops characters file systems reject and collapses whitespace", () => {
    expect(pngFileName('  DEV / TEST: "схема"\n v2 ')).toBe("DEV TEST схема v2.png");
  });

  it("keeps words apart a slash separated", () => {
    expect(pngFileName("пользователей/источников")).toBe("пользователей источников.png");
  });

  it("falls back when there is no usable name", () => {
    expect(pngFileName(undefined)).toBe("scribble.png");
    expect(pngFileName(" /:* ")).toBe("scribble.png");
  });
});
