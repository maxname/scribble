// How big a picture is once decoded, read from its header without decoding
// it (pure; the server's image check and the browser before it decodes a
// picture). A small file can hold a huge picture — an 8 KB PNG of 8192 ×
// 8192 px decodes to 256 MB of pixels — so pictures past these bounds are
// refused or skipped before anything decodes them.

// The library's limit on one image file.
export const MAX_ASSET_BYTES = 512 * 1024;
// Bounds on a decoded raster picture (PNG, JPEG, GIF, WebP).
export const MAX_IMAGE_SIDE = 4096;
export const MAX_IMAGE_PIXELS = 16_000_000;
// SVGs are drawn at our own size; a declared width or height past this is
// absurd (and some browsers rasterize at the declared size first).
export const MAX_SVG_SIDE = 16_384;

export interface ImageSize {
  width: number;
  height: number;
}

export type RasterType = "png" | "jpeg" | "gif" | "webp";

const byte = (bytes: Uint8Array, at: number) => bytes[at] ?? 0;
const u16be = (bytes: Uint8Array, at: number) => (byte(bytes, at) << 8) | byte(bytes, at + 1);
const u16le = (bytes: Uint8Array, at: number) => byte(bytes, at) | (byte(bytes, at + 1) << 8);
const u24le = (bytes: Uint8Array, at: number) => u16le(bytes, at) | (byte(bytes, at + 2) << 16);
const u32be = (bytes: Uint8Array, at: number) =>
  ((u16be(bytes, at) << 16) | u16be(bytes, at + 2)) >>> 0;
const ascii = (bytes: Uint8Array, at: number, text: string) =>
  [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0));

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export const isPng = (bytes: Uint8Array) => PNG_SIGNATURE.every((b, i) => bytes[i] === b);

let crcTable: Uint32Array | undefined;

function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const b of bytes) crc = (crcTable[(crc ^ b) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// A PNG's size from its IHDR chunk — which must come first, be 13 bytes long
// and pass its CRC; null when it does not (a broken or foreign file).
export function pngSize(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 33 || !isPng(bytes)) return null;
  if (u32be(bytes, 8) !== 13 || !ascii(bytes, 12, "IHDR")) return null;
  if (crc32(bytes.subarray(12, 29)) !== u32be(bytes, 29)) return null;
  const width = u32be(bytes, 16);
  const height = u32be(bytes, 20);
  // The spec allows 1 … 2³¹-1.
  if (width === 0 || height === 0 || width > 0x7fffffff || height > 0x7fffffff) return null;
  return { width, height };
}

function gifSize(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 10) return null;
  const width = u16le(bytes, 6);
  const height = u16le(bytes, 8);
  return width && height ? { width, height } : null;
}

// The frame header (SOFn) after the markers before it.
function jpegSize(bytes: Uint8Array): ImageSize | null {
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = byte(bytes, at + 1);
    if (marker === 0xff) {
      at++; // fill byte
      continue;
    }
    at += 2;
    // Markers without a length.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    // End of image or start of scan before any frame header.
    if (marker === 0xd9 || marker === 0xda) return null;
    const length = u16be(bytes, at);
    if (length < 2) return null;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (length < 7 || at + 7 > bytes.length) return null;
      const height = u16be(bytes, at + 3);
      const width = u16be(bytes, at + 5);
      return width && height ? { width, height } : null;
    }
    at += length;
  }
  return null;
}

function webpSize(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 30) return null;
  if (ascii(bytes, 12, "VP8X")) {
    return { width: u24le(bytes, 24) + 1, height: u24le(bytes, 27) + 1 };
  }
  if (ascii(bytes, 12, "VP8L")) {
    if (bytes[20] !== 0x2f) return null;
    const b1 = byte(bytes, 21);
    const b2 = byte(bytes, 22);
    const b3 = byte(bytes, 23);
    const b4 = byte(bytes, 24);
    return {
      width: 1 + (((b2 & 0x3f) << 8) | b1),
      height: 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6)),
    };
  }
  if (ascii(bytes, 12, "VP8 ")) {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    const width = u16le(bytes, 26) & 0x3fff;
    const height = u16le(bytes, 28) & 0x3fff;
    return width && height ? { width, height } : null;
  }
  return null;
}

// A raster picture's type and size from its header (size null: the header
// is broken); null when it is none of the types browsers decode that we know.
export function rasterSize(bytes: Uint8Array): { type: RasterType; size: ImageSize | null } | null {
  if (isPng(bytes)) return { type: "png", size: pngSize(bytes) };
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { type: "jpeg", size: jpegSize(bytes) };
  }
  if (ascii(bytes, 0, "GIF87a") || ascii(bytes, 0, "GIF89a")) {
    return { type: "gif", size: gifSize(bytes) };
  }
  if (ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP")) {
    return { type: "webp", size: webpSize(bytes) };
  }
  return null;
}

// Why a raster picture of this size is not decoded (Russian), or null.
export function sizeProblem({ width, height }: ImageSize): string | null {
  if (width > MAX_IMAGE_SIDE || height > MAX_IMAGE_SIDE) {
    return `картинка больше ${MAX_IMAGE_SIDE} px по стороне (${width} × ${height})`;
  }
  if (width * height > MAX_IMAGE_PIXELS) {
    return `картинка больше ${MAX_IMAGE_PIXELS / 1_000_000} Мпикс (${width} × ${height})`;
  }
  return null;
}

// px per unit of absolute CSS lengths; relative ones (em, %) set no size.
const UNITS: Record<string, number> = {
  "": 1,
  px: 1,
  pt: 4 / 3,
  pc: 16,
  mm: 96 / 25.4,
  cm: 96 / 2.54,
  in: 96,
  q: 96 / 101.6,
};

function svgLength(tag: string, attribute: "width" | "height"): number | null {
  const value = new RegExp(`\\s${attribute}\\s*=\\s*(["'])([^"']*)\\1`, "i").exec(tag)?.[2];
  const match = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z%]*)\s*$/i.exec(value ?? "");
  const factor = UNITS[match?.[2]?.toLowerCase() ?? "%"];
  return match && factor !== undefined ? Number(match[1]) * factor : null;
}

// The width and height an SVG's root declares, in px (null: not given or
// relative).
export function svgSize(text: string): { width: number | null; height: number | null } {
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0] ?? "";
  return { width: svgLength(tag, "width"), height: svgLength(tag, "height") };
}

// Why an SVG of this declared size is not drawn (Russian), or null.
export function svgProblem(text: string): string | null {
  const { width, height } = svgSize(text);
  return Math.max(width ?? 0, height ?? 0) > MAX_SVG_SIDE
    ? `SVG больше ${MAX_SVG_SIDE} px по стороне`
    : null;
}

// Why a picture is not safe to decode (Russian), or null: raster pictures by
// their header, SVGs by their declared size; anything else is refused, as
// there is no telling how big it is.
export function decodeProblem(bytes: Uint8Array): string | null {
  const raster = rasterSize(bytes);
  if (raster) {
    return raster.size
      ? sizeProblem(raster.size)
      : `заголовок ${raster.type.toUpperCase()} повреждён`;
  }
  // The root tag comes early (after a declaration, comments, a doctype).
  const text = new TextDecoder().decode(bytes.subarray(0, 64 * 1024));
  return /<svg\b/i.test(text) ? svgProblem(text) : "формат картинки не поддерживается";
}
