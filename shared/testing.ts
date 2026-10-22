// Fixtures for tests (not used by the app).
import { crc32 } from "node:zlib";

const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

// A PNG's signature and IHDR chunk — what its size is read from — with
// `rest` after them (the bytes of a picture of that size compress to little).
export function pngHeader(width: number, height: number, rest = 0): Uint8Array<ArrayBuffer> {
  const chunk = [0x49, 0x48, 0x44, 0x52, ...be32(width), ...be32(height), 8, 6, 0, 0, 0];
  const header = [
    ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    ...be32(13),
    ...chunk,
    ...be32(crc32(new Uint8Array(chunk))),
  ];
  const bytes = new Uint8Array(header.length + rest);
  bytes.set(header);
  return bytes;
}

// Numbers in [0, 1) from `seed`, the same every run (randomised tests repeat
// exactly).
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
