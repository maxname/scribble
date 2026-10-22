// A ZIP archive of stored (uncompressed) files, built a file at a time
// without blocking the page: each file's checksum is worked out a slice at a
// time between turns of the event loop, and the archive is a Blob of the
// added Blobs and their headers, so its bytes are never copied together in
// JavaScript. For files compressed already (PNG: deflating them again saves
// next to nothing). The layout is fflate's `zipSync` with `level: 0`: sizes
// and checksums in the local headers, UTF-8 names flagged; no ZIP64 (≤ 4 GB,
// ≤ 65535 files).

import { pacer } from "./tasks";

// Bytes checksummed per step (a few ms).
const SLICE = 1024 * 1024;
const LIMIT = 0xffffffff;

const TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

// CRC-32 of `bytes`, going on from `crc` (the checksum of what came before).
export function crc32(bytes: Uint8Array, crc = 0): number {
  let c = ~crc;
  for (let i = 0; i < bytes.length; i++) {
    c = (TABLE[(c ^ (bytes[i] as number)) & 0xff] as number) ^ (c >>> 8);
  }
  return ~c >>> 0;
}

// The time as MS-DOS writes it: [time, date].
function dosStamp(at: Date): [number, number] {
  const year = Math.min(Math.max(at.getFullYear(), 1980), 2107);
  return [
    (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1),
    ((year - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate(),
  ];
}

interface Entry {
  name: Uint8Array;
  flags: number;
  crc: number;
  size: number;
  offset: number;
}

export class StoredZip {
  private parts: BlobPart[] = [];
  private entries: Entry[] = [];
  private offset = 0;
  private readonly stamp: [number, number];

  constructor(at = new Date()) {
    this.stamp = dosStamp(at);
  }

  get count(): number {
    return this.entries.length;
  }

  // Adds `data` as `name` ("folder/file.png"). Throws the signal's reason
  // when it aborts meanwhile (nothing is added then).
  async add(name: string, data: Blob, signal?: AbortSignal): Promise<void> {
    const bytes = new Uint8Array(await data.arrayBuffer());
    const pace = pacer(signal);
    let crc = 0;
    for (let at = 0; at < bytes.length; at += SLICE) {
      await pace();
      crc = crc32(bytes.subarray(at, at + SLICE), crc);
    }
    signal?.throwIfAborted();
    const encoded = new TextEncoder().encode(name);
    if (this.entries.length >= 0xffff || this.offset + 30 + encoded.length + bytes.length > LIMIT) {
      throw new Error("Архив получается больше 4 ГБ");
    }
    const entry: Entry = {
      name: encoded,
      // Bit 11: the name is UTF-8.
      flags: encoded.length === name.length ? 0 : 0x800,
      crc,
      size: bytes.length,
      offset: this.offset,
    };
    const header = new Uint8Array(30 + encoded.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    this.writeCommon(view, 4, entry);
    header.set(encoded, 30);
    this.parts.push(header, data);
    this.entries.push(entry);
    this.offset += header.length + entry.size;
  }

  // The archive. The added files are its now: this one starts empty again.
  finish(): Blob {
    const directory = this.entries.map((entry) => {
      const record = new Uint8Array(46 + entry.name.length);
      const view = new DataView(record.buffer);
      view.setUint32(0, 0x02014b50, true);
      view.setUint16(4, 20, true); // made by: version 2.0, MS-DOS
      this.writeCommon(view, 6, entry);
      // Comment length, disk, attributes: none.
      view.setUint32(42, entry.offset, true);
      record.set(entry.name, 46);
      return record;
    });
    const size = directory.reduce((sum, record) => sum + record.length, 0);
    const end = new Uint8Array(22);
    const view = new DataView(end.buffer);
    view.setUint32(0, 0x06054b50, true);
    view.setUint16(8, this.entries.length, true);
    view.setUint16(10, this.entries.length, true);
    view.setUint32(12, size, true);
    view.setUint32(16, this.offset, true);
    const archive = new Blob([...this.parts, ...directory, end], { type: "application/zip" });
    this.clear();
    return archive;
  }

  // Drops what was added (a cancelled archive leaves nothing behind).
  clear(): void {
    this.parts = [];
    this.entries = [];
    this.offset = 0;
  }

  // From «version needed» to «extra field length»: the same in a local
  // header and a central directory record.
  private writeCommon(view: DataView, at: number, entry: Entry): void {
    view.setUint16(at, 20, true); // version needed: 2.0
    view.setUint16(at + 2, entry.flags, true);
    view.setUint16(at + 4, 0, true); // stored
    view.setUint16(at + 6, this.stamp[0], true);
    view.setUint16(at + 8, this.stamp[1], true);
    view.setUint32(at + 10, entry.crc, true);
    view.setUint32(at + 14, entry.size, true);
    view.setUint32(at + 18, entry.size, true);
    view.setUint16(at + 22, entry.name.length, true);
    view.setUint16(at + 24, 0, true);
  }
}
