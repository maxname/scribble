import { describe, expect, it } from "vitest";
import { APP_TITLE, documentTitle } from "./document-title";

describe("documentTitle", () => {
  it("puts the most specific first and the app last", () => {
    expect(documentTitle("Page 1", "Платёжный шлюз")).toBe("Page 1 · Платёжный шлюз — scribble");
    expect(documentTitle("Проекты")).toBe("Проекты — scribble");
  });

  it("leaves out missing and blank parts", () => {
    expect(documentTitle(undefined, "Платёжный шлюз")).toBe("Платёжный шлюз — scribble");
    expect(documentTitle("  Page 1 ", null, "")).toBe("Page 1 — scribble");
  });

  it("is the app's name alone when nothing is known", () => {
    expect(documentTitle()).toBe(APP_TITLE);
    expect(documentTitle(undefined, " ")).toBe(APP_TITLE);
  });
});
