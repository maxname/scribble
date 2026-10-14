// Reading a ZIP archive from an untrusted source within bounds (pure; the
// project import on the server and its check in the browser). The central
// directory lists the entries without inflating anything; an entry is
// inflated only when asked for, a few KB of input at a time, and refused as
// soon as it comes out longer than the size it declares — so callers can
// check declared sizes against their limits before inflating anything.
//
// fflate's `unzipSync` is not enough here: its `filter` picks entries by name
// and declared size, but a picked entry is inflated into a buffer of its
// declared size and decoded to the end of its data whatever it holds (the
// excess silently dropped), so an entry that understates its size burns CPU
// on everything it really holds — ~1000× its compressed size.
import { Inflate, strFromU8 } from "fflate";

export interface ZipEntry {
  name: string;
  // General purpose flags (bit 0: encrypted).
  flags: number;
  // 0 stored, 8 deflated; anything else is refused when read.
  method: number;
  compressedSize: number;
  // What the entry says it unpacks to.
  size: number;
  // Where its local header starts.
  offset: number;
}

export class ZipError extends Error {
  // A bound was hit (as opposed to a broken archive).
  readonly tooLarge: boolean;

  constructor(message: string, tooLarge = false) {
    super(message);
    this.name = "ZipError";
    this.tooLarge = tooLarge;
  }
}

// Compressed bytes inflated per step: one step yields ~1 MB at most (DEFLATE
// expands ~1032× at best), which bounds the overshoot past a declared size.
export const INFLATE_STEP = 4096;

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

// The archive's entries by name, from its central directory; a name listed
// twice maps to null (ambiguous: refused when read). More than `maxEntries`
// is refused without reading them.
export function zipEntries(bytes: Uint8Array, maxEntries: number): Map<string, ZipEntry | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record: the last 22 bytes, unless a comment (≤ 64 KB) follows it.
  let end = bytes.length - 22;
  const first = Math.max(0, end - 0xffff);
  while (end >= first && view.getUint32(end, true) !== EOCD) end--;
  if (end < first) {
    throw new ZipError("not a zip archive");
  }
  const count = view.getUint16(end + 10, true);
  const size = view.getUint32(end + 12, true);
  const start = view.getUint32(end + 16, true);
  if (count === 0xffff || start === 0xffffffff || view.getUint16(end + 4, true) !== 0) {
    throw new ZipError("ZIP64 and multi-part archives are not supported");
  }
  if (count > maxEntries) {
    throw new ZipError(`more than ${maxEntries} files in the archive`, true);
  }
  const stop = start + size;
  if (stop > end) {
    throw new ZipError("broken central directory");
  }
  const entries = new Map<string, ZipEntry | null>();
  let at = start;
  for (let i = 0; i < count; i++) {
    if (at + 46 > stop || view.getUint32(at, true) !== CENTRAL) {
      throw new ZipError("broken central directory");
    }
    const flags = view.getUint16(at + 8, true);
    const nameLength = view.getUint16(at + 28, true);
    const next =
      at + 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (next > stop) {
      throw new ZipError("broken central directory");
    }
    // Names are UTF-8 when flagged, else (as fflate reads them) Latin-1.
    const name = strFromU8(bytes.subarray(at + 46, at + 46 + nameLength), !(flags & 0x800));
    entries.set(
      name,
      entries.has(name)
        ? null
        : {
            name,
            flags,
            method: view.getUint16(at + 10, true),
            compressedSize: view.getUint32(at + 20, true),
            size: view.getUint32(at + 24, true),
            offset: view.getUint32(at + 42, true),
          },
    );
    at = next;
  }
  return entries;
}

// An entry's bytes, exactly as many as it declares — anything else (more,
// fewer, corrupt data, encryption, another method) is a ZipError. Callers
// check `entry.size` against their limits first: that is all it allocates.
export function unzipEntry(bytes: Uint8Array, entry: ZipEntry): Uint8Array {
  const { name } = entry;
  if (entry.flags & 1) {
    throw new ZipError(`${name} is encrypted`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const header = entry.offset;
  if (header + 30 > bytes.length || view.getUint32(header, true) !== LOCAL) {
    throw new ZipError(`${name} is broken`);
  }
  const start = header + 30 + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
  if (start + entry.compressedSize > bytes.length) {
    throw new ZipError(`${name} is cut short`);
  }
  const data = bytes.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) {
    if (data.length !== entry.size) {
      throw new ZipError(`${name} is not the size it says`);
    }
    return data.slice();
  }
  if (entry.method !== 8) {
    throw new ZipError(`${name} uses an unsupported compression`);
  }
  const out = new Uint8Array(entry.size);
  let length = 0;
  const inflate = new Inflate((chunk) => {
    if (length + chunk.length > out.length) {
      throw new ZipError(`${name} is larger than it says`);
    }
    out.set(chunk, length);
    length += chunk.length;
  });
  try {
    let at = 0;
    do {
      const next = at + INFLATE_STEP;
      inflate.push(data.subarray(at, next), next >= data.length);
      at = next;
    } while (at < data.length);
  } catch (error) {
    if (error instanceof ZipError) throw error;
    throw new ZipError(`${name} is corrupt`);
  }
  if (length !== out.length) {
    throw new ZipError(`${name} is smaller than it says`);
  }
  return out;
}
