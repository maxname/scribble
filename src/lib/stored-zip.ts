// A ZIP archive of stored (uncompressed) files, written a file at a time to
// a sink without blocking the page: in memory (`memorySink`: a Blob of the
// added Blobs and their headers, so its bytes are never copied together in
// JavaScript) or straight to a file (download.ts `fileSink`: each file goes
// to disk as it comes, so only the one being added is held). Each file's
// checksum is worked out from slices of its Blob between turns of the event
// loop (a slice at a time is read, never the whole file), before anything of
// it is written — so the local headers carry the real sizes and checksum: no
// data descriptors (which stored entries cannot well have: some readers,
// Java's ZipInputStream among them, refuse them) and no seeking back. For
// files compressed already (PNG: deflating them again saves next to
// nothing). The layout is fflate's `zipSync` with `level: 0`, UTF-8 names
// flagged; no ZIP64 (≤ 4 GB, ≤ 65535 files).

import { pacer } from "./tasks";

// Bytes checksummed per step (a few ms): the most of a file read at once.
export const CRC_SLICE = 1024 * 1024;
// The largest archive without ZIP64 (offsets and sizes are 32-bit).
export const ZIP_MAX_BYTES = 0xffffffff;
const MAX_FILES = 0xffff;
const LOCAL_HEADER = 30;
const CENTRAL_RECORD = 46;
const END_RECORD = 22;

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

// CRC-32 of a Blob, read `CRC_SLICE` bytes at a time with turns for the event
// loop between. Throws the signal's reason when it aborts meanwhile.
export async function blobCrc32(data: Blob, signal?: AbortSignal): Promise<number> {
  const pace = pacer(signal);
  let crc = 0;
  for (let at = 0; at < data.size; at += CRC_SLICE) {
    await pace();
    crc = crc32(new Uint8Array(await data.slice(at, at + CRC_SLICE).arrayBuffer()), crc);
  }
  signal?.throwIfAborted();
  return crc;
}

// Where an archive's bytes go, in order.
export interface ZipSink<T> {
  // Appends a part (called one at a time).
  write(part: Uint8Array<ArrayBuffer> | Blob): Promise<void>;
  // The archive is whole: saves it — the commit (a file being written is put
  // in place) — and gives what it was written to. Refused after abort.
  close(): Promise<T>;
  // Before close: drops what was written (a file picked to be replaced
  // keeps what it had); writes and close after it are dropped or refused.
  // Once close has started it cannot undo it: it waits for close to end.
  // Calling it again does nothing.
  abort(): Promise<void>;
}

// In memory: the archive is a Blob of the written parts (kept, not copied).
export function memorySink(): ZipSink<Blob> {
  let parts: BlobPart[] = [];
  let state: "open" | "closed" | "dropped" = "open";
  return {
    write: async (part) => {
      if (state === "open") parts.push(part);
    },
    close: async () => {
      if (state === "dropped") {
        throw new DOMException("The archive was stopped", "InvalidStateError");
      }
      const archive = new Blob(parts, { type: "application/zip" });
      parts = [];
      state = "closed";
      return archive;
    },
    abort: async () => {
      if (state !== "open") return;
      parts = [];
      state = "dropped";
    },
  };
}

// The archive would grow past `limit` bytes (`bytes` with the file that did
// not go in). Nothing of that file is written.
export class ArchiveTooLarge extends Error {
  readonly limit: number;
  readonly bytes: number;

  constructor(limit: number, bytes: number) {
    super(`The archive would take ${bytes} bytes, more than ${limit}`);
    this.name = "ArchiveTooLarge";
    this.limit = limit;
    this.bytes = bytes;
  }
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

export interface StoredZipOptions {
  // The files' time (default: now).
  at?: Date;
  // The most bytes the whole archive may take (ZIP_MAX_BYTES at most).
  limit?: number;
}

export class StoredZip<T> {
  private readonly sink: ZipSink<T>;
  private readonly stamp: [number, number];
  private readonly limit: number;
  private entries: Entry[] = [];
  // Bytes written so far, and what the central directory will add.
  private offset = 0;
  private directory = END_RECORD;
  private aborting: Promise<void> | null = null;

  constructor(sink: ZipSink<T>, { at = new Date(), limit = ZIP_MAX_BYTES }: StoredZipOptions = {}) {
    this.sink = sink;
    this.stamp = dosStamp(at);
    this.limit = Math.min(limit, ZIP_MAX_BYTES);
  }

  get count(): number {
    return this.entries.length;
  }

  // The archive's size if it were finished now.
  get size(): number {
    return this.offset + this.directory;
  }

  // Adds `data` as `name` ("folder/file.png"): checksummed first, then its
  // header and the data written. Throws ArchiveTooLarge when the archive
  // would pass its limit, the signal's reason when it aborts meanwhile
  // (nothing of the file is written then).
  async add(name: string, data: Blob, signal?: AbortSignal): Promise<void> {
    const encoded = new TextEncoder().encode(name);
    if (this.entries.length >= MAX_FILES) {
      throw new Error("В архиве больше 65 535 файлов");
    }
    const grown = this.size + LOCAL_HEADER + CENTRAL_RECORD + 2 * encoded.length + data.size;
    if (grown > this.limit) {
      throw new ArchiveTooLarge(this.limit, grown);
    }
    const crc = await blobCrc32(data, signal);
    const entry: Entry = {
      name: encoded,
      // Bit 11: the name is UTF-8.
      flags: encoded.length === name.length ? 0 : 0x800,
      crc,
      size: data.size,
      offset: this.offset,
    };
    const header = new Uint8Array(LOCAL_HEADER + encoded.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    this.writeCommon(view, 4, entry);
    header.set(encoded, LOCAL_HEADER);
    await this.sink.write(header);
    await this.sink.write(data);
    this.entries.push(entry);
    this.offset += header.length + entry.size;
    this.directory += CENTRAL_RECORD + encoded.length;
  }

  // Writes the central directory and closes the sink: the archive. Throws
  // the signal's reason when it aborts before the sink's close (nothing is
  // saved then). The close is the commit: `onSaving` is called as it starts,
  // and from then on the signal no longer counts — the archive is saved, or
  // the close fails.
  async finish(signal?: AbortSignal, onSaving?: () => void): Promise<T> {
    signal?.throwIfAborted();
    const directory = new Uint8Array(this.directory);
    const view = new DataView(directory.buffer);
    let at = 0;
    for (const entry of this.entries) {
      view.setUint32(at, 0x02014b50, true);
      view.setUint16(at + 4, 20, true); // made by: version 2.0, MS-DOS
      this.writeCommon(view, at + 6, entry);
      // Comment length, disk, attributes: none.
      view.setUint32(at + 42, entry.offset, true);
      directory.set(entry.name, at + CENTRAL_RECORD);
      at += CENTRAL_RECORD + entry.name.length;
    }
    view.setUint32(at, 0x06054b50, true);
    view.setUint16(at + 8, this.entries.length, true);
    view.setUint16(at + 10, this.entries.length, true);
    view.setUint32(at + 12, at, true);
    view.setUint32(at + 16, this.offset, true);
    this.entries = [];
    await this.sink.write(directory);
    signal?.throwIfAborted();
    onSaving?.();
    return this.sink.close();
  }

  // Drops the archive before it is saved: nothing it wrote is kept (a file
  // picked to be replaced keeps what it had). Once finish has started the
  // sink's close it cannot: it waits for the close (the sink's abort). Once;
  // calling it again waits for that.
  abort(): Promise<void> {
    this.entries = [];
    this.aborting ??= this.sink.abort();
    return this.aborting;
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
