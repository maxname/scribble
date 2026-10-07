import { describe, expect, it } from "vitest";
import { checkImage, MAX_ASSET_BYTES } from "./assets.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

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
});
