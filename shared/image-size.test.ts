import { describe, expect, it } from "vitest";
import {
  decodeProblem,
  MAX_IMAGE_SIDE,
  pngSize,
  rasterSize,
  sizeProblem,
  svgProblem,
  svgSize,
} from "./image-size.ts";
import { pngHeader } from "./testing.ts";

const text = (value: string) => new TextEncoder().encode(value);

describe("pngSize", () => {
  it("reads the size from the IHDR chunk", () => {
    expect(pngSize(pngHeader(1, 1))).toEqual({ width: 1, height: 1 });
    expect(pngSize(pngHeader(8192, 8192))).toEqual({ width: 8192, height: 8192 });
  });

  it("refuses a broken or missing IHDR", () => {
    const badCrc = pngHeader(64, 64);
    badCrc[32] = (badCrc[32] ?? 0) ^ 1;
    const badLength = pngHeader(64, 64);
    badLength[11] = 14;
    const badType = pngHeader(64, 64);
    badType[12] = 0x69; // "iHDR"
    for (const bytes of [
      badCrc,
      badLength,
      badType,
      pngHeader(0, 64),
      pngHeader(64, 2 ** 31),
      pngHeader(64, 64).subarray(0, 30),
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]),
    ]) {
      expect(pngSize(bytes)).toBeNull();
    }
  });
});

describe("rasterSize", () => {
  it("reads JPEG, GIF and WebP headers too", () => {
    // SOI, an APP0 segment, then the frame header.
    const jpeg = new Uint8Array([
      ...[0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46],
      ...[0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0x00, 0x03, 0x00, 0x03, 1, 0x22, 0, 2, 0x11, 1],
    ]);
    expect(rasterSize(jpeg)).toEqual({ type: "jpeg", size: { width: 768, height: 512 } });
    const gif = new Uint8Array([...text("GIF89a"), 0x40, 0x01, 0xf0, 0x00, 0, 0]);
    expect(rasterSize(gif)).toEqual({ type: "gif", size: { width: 320, height: 240 } });
    const webp = new Uint8Array(30);
    webp.set(text("RIFF"));
    webp.set(text("WEBPVP8X"), 8);
    webp.set([0xff, 0x1f, 0x00, 0x0f, 0x00, 0x00], 24); // 8192 × 16
    expect(rasterSize(webp)).toEqual({ type: "webp", size: { width: 8192, height: 16 } });
    expect(rasterSize(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toEqual({
      type: "jpeg",
      size: null,
    });
    expect(rasterSize(text("<svg/>"))).toBeNull();
  });
});

describe("sizeProblem", () => {
  it("refuses long sides and too many pixels", () => {
    expect(sizeProblem({ width: MAX_IMAGE_SIDE, height: 1000 })).toBeNull();
    expect(sizeProblem({ width: MAX_IMAGE_SIDE + 1, height: 1 })).toMatch(/4096 px/);
    expect(sizeProblem({ width: 4096, height: 4096 })).toMatch(/Мпикс/);
  });
});

describe("svgSize", () => {
  it("reads the root's absolute width and height in px", () => {
    expect(svgSize('<?xml version="1.0"?><svg width="24" height=\'32px\'>')).toEqual({
      width: 24,
      height: 32,
    });
    expect(svgSize('<svg width="1in" height="2.54cm"/>')).toEqual({ width: 96, height: 96 });
    expect(svgSize('<svg width="1em" height="100%" stroke-width="9e9"/>')).toEqual({
      width: null,
      height: null,
    });
    expect(svgSize('<svg viewBox="0 0 24 24"><rect width="99999"/></svg>')).toEqual({
      width: null,
      height: null,
    });
  });

  it("refuses absurd declared sizes", () => {
    expect(svgProblem('<svg width="20000" height="10">')).toMatch(/SVG/);
    expect(svgProblem('<svg width="1e9">')).toMatch(/SVG/);
    expect(svgProblem('<svg width="512" height="512">')).toBeNull();
  });
});

describe("decodeProblem", () => {
  it("lets through what is safe to decode and nothing else", () => {
    expect(decodeProblem(pngHeader(256, 256))).toBeNull();
    expect(decodeProblem(pngHeader(8192, 8192))).toMatch(/4096 px/);
    expect(decodeProblem(pngHeader(64, 64).subarray(0, 20))).toMatch(/PNG/);
    expect(decodeProblem(text('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(decodeProblem(text('<svg width="100000" height="100000"/>'))).toMatch(/SVG/);
    expect(decodeProblem(text("BM"))).toMatch(/формат/);
  });
});
