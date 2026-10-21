import { describe, expect, it } from "vitest";
import { CANVAS_FONTS, FONT_SAMPLE, LABEL_FONTS, loadCanvasFonts } from "./canvas-fonts";

describe("canvas fonts", () => {
  it("load every face with a Latin and a Cyrillic letter", async () => {
    const calls: [string, string | undefined][] = [];
    await loadCanvasFonts({
      load: (font: string, text?: string) => {
        calls.push([font, text]);
        return Promise.resolve([]);
      },
    });
    expect(calls.map(([font]) => font)).toEqual(CANVAS_FONTS);
    expect(calls.every(([, text]) => text === FONT_SAMPLE)).toBe(true);
    expect(FONT_SAMPLE).toMatch(/[A-Za-z]/);
    expect(FONT_SAMPLE).toMatch(/[а-яё]/i);
  });

  it("settle when a face fails", async () => {
    await expect(
      loadCanvasFonts({ load: () => Promise.reject(new Error("offline")) }, ["400 16px x"]),
    ).resolves.toBeDefined();
  });

  it("cover the labels and the chips' mono face", () => {
    expect(CANVAS_FONTS).toEqual(expect.arrayContaining(LABEL_FONTS));
    expect(CANVAS_FONTS.some((font) => font.startsWith("500 10px") && font.includes("Mono"))).toBe(
      true,
    );
  });
});
