import { describe, expect, it } from "vitest";
import { pngHeader } from "../shared/testing.ts";
import { checkImage, MAX_ASSET_BYTES } from "./assets.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const PNG = pngHeader(64, 64, 100);

describe("checkImage", () => {
  it("recognises PNG by its signature, whatever the name", () => {
    expect(checkImage(PNG)).toEqual({ ok: true, mime: "image/png" });
  });

  it("accepts plain SVG, with an XML declaration, comments or a BOM", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24z"/></svg>';
    expect(checkImage(bytes(svg))).toEqual({ ok: true, mime: "image/svg+xml" });
    expect(checkImage(bytes(`﻿<?xml version="1.0"?>\n<!-- icon -->\n${svg}`)).ok).toBe(true);
  });

  it("refuses SVGs that could run code or load from elsewhere", () => {
    const wrap = (inner: string) => bytes(`<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`);
    for (const inner of [
      "<script>alert(1)</script>",
      "<script/>",
      '<script\nhref="x"/>',
      '<rect onload="alert(1)"/>',
      '<a href="javascript:alert(1)"><rect/></a>',
      '<image href="https://evil.example/x.png"/>',
      '<image xlink:href="//evil.example/x.png"/>',
      "<foreignObject><div/></foreignObject>",
      "<style>@import url(https://evil.example/a.css);</style>",
      '<rect style="fill:url(https://evil.example/p)"/>',
    ]) {
      expect(checkImage(wrap(inner)).ok, inner).toBe(false);
    }
    expect(checkImage(bytes('<!DOCTYPE svg [<!ENTITY x "y">]><svg/>')).ok).toBe(false);
  });

  it("refuses other files, empty ones and too large ones", () => {
    expect(checkImage(bytes("<html><body/></html>")).ok).toBe(false);
    expect(checkImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])).ok).toBe(false); // JPEG
    expect(checkImage(new Uint8Array(0)).ok).toBe(false);
    const big = new Uint8Array(MAX_ASSET_BYTES + 1);
    big.set(PNG);
    expect(checkImage(big).ok).toBe(false);
  });

  it("refuses pictures too big to decode, whatever their file size", () => {
    // The audit's probe: 8 KB that decode to 8192 × 8192 px (256 MB).
    const bomb = checkImage(pngHeader(8192, 8192, 8_196));
    expect(bomb.ok).toBe(false);
    expect(bomb.ok ? "" : bomb.reason).toMatch(/4096 px/);
    expect(checkImage(pngHeader(4096, 2048)).ok).toBe(true);
    expect(checkImage(pngHeader(1, 40_000)).ok).toBe(false);
    const svg = (size: string) =>
      bytes(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"/>`);
    expect(checkImage(svg("24")).ok).toBe(true);
    expect(checkImage(svg("1000000")).ok).toBe(false);
  });

  it("refuses a PNG whose IHDR is broken", () => {
    const badCrc = pngHeader(64, 64);
    badCrc[29] = (badCrc[29] ?? 0) ^ 0xff;
    const truncated = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
    for (const png of [badCrc, truncated, pngHeader(0, 64)]) {
      const check = checkImage(png);
      expect(check.ok).toBe(false);
      expect(check.ok ? "" : check.reason).toMatch(/PNG/);
    }
  });
});
