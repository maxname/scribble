import { strToU8, unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { unzipEntry, zipEntries } from "../../shared/zip.ts";
import {
  ArchiveTooLarge,
  blobCrc32,
  CRC_SLICE,
  crc32,
  memorySink,
  StoredZip,
  ZIP_MAX_BYTES,
  type ZipSink,
} from "./stored-zip";

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
// Byte for byte (toEqual walks megabytes element by element, slowly).
const same = (a: Uint8Array | undefined, b: Uint8Array) =>
  a !== undefined && Buffer.from(a).equals(Buffer.from(b));

// Not quite random, not compressible either: a stand-in for PNG data.
function noise(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  let x = 2463534242;
  for (let i = 0; i < length; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    bytes[i] = x & 0xff;
  }
  return bytes;
}

// A sink that keeps what was written, part by part, and what happened to it.
function recordingSink() {
  const parts: (Uint8Array | Blob)[] = [];
  const log: string[] = [];
  const sink: ZipSink<Blob> = {
    write: async (part) => {
      parts.push(part);
      log.push(`write ${part instanceof Blob ? part.size : part.length}`);
    },
    close: async () => {
      log.push("close");
      return new Blob(parts as BlobPart[]);
    },
    abort: async () => {
      log.push("abort");
    },
  };
  const written = () =>
    parts.reduce((sum, part) => sum + (part instanceof Blob ? part.size : part.length), 0);
  return { sink, parts, log, written };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("crc32", () => {
  it("is the standard CRC-32", () => {
    expect(crc32(strToU8("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it("goes on from the checksum of what came before", () => {
    const data = noise(10_000);
    expect(crc32(data.subarray(3000), crc32(data.subarray(0, 3000)))).toBe(crc32(data));
  });
});

describe("blobCrc32", () => {
  it("checksums a Blob a slice at a time, never reading it whole", async () => {
    const data = noise(2.5 * CRC_SLICE);
    const blob = new Blob([data]);
    const slice = vi.spyOn(Blob.prototype, "slice");
    const read = vi.spyOn(Blob.prototype, "arrayBuffer");
    expect(await blobCrc32(blob)).toBe(crc32(data));
    // Three slices of at most CRC_SLICE bytes; only slices are read.
    expect(slice.mock.calls).toEqual([
      [0, CRC_SLICE],
      [CRC_SLICE, 2 * CRC_SLICE],
      [2 * CRC_SLICE, 3 * CRC_SLICE],
    ]);
    const lengths = await Promise.all(
      read.mock.results.map(async (result) => ((await result.value) as ArrayBuffer).byteLength),
    );
    expect(lengths).toEqual([CRC_SLICE, CRC_SLICE, 0.5 * CRC_SLICE]);
    expect(await blobCrc32(new Blob([]))).toBe(0);
  });

  it("throws the signal's reason when it aborts", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(blobCrc32(new Blob([noise(10)]), controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});

describe("StoredZip", () => {
  it("stores the files as they are, readable by fflate and by our reader", async () => {
    const big = noise(2.5 * 1024 * 1024); // checksummed in several slices
    const small = strToU8("png");
    const zip = new StoredZip(memorySink(), { at: new Date(2026, 9, 14, 18, 52, 30) });
    await zip.add("Страница 1/Схема.png", new Blob([big]));
    await zip.add("plain.png", new Blob([small]));
    expect(zip.count).toBe(2);
    const size = zip.size;
    const archive = await zip.finish();
    expect(archive.type).toBe("application/zip");
    expect(archive.size).toBe(size);
    const bytes = await bytesOf(archive);

    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(["Страница 1/Схема.png", "plain.png"]);
    expect(same(files["Страница 1/Схема.png"], big)).toBe(true);
    expect(files["plain.png"]).toEqual(small);

    const entries = zipEntries(bytes, 10);
    const first = entries.get("Страница 1/Схема.png");
    expect(first).toMatchObject({ method: 0, size: big.length, compressedSize: big.length });
    expect(first && same(unzipEntry(bytes, first), big)).toBe(true);
    // A UTF-8 name is flagged as such; sizes and checksum are in the local
    // header (no data descriptor), as zipSync writes them.
    expect(first?.flags).toBe(0x800);
    expect(entries.get("plain.png")?.flags).toBe(0);
    const local = new DataView(bytes.buffer, 0, 30);
    expect(local.getUint32(14, true)).toBe(crc32(big));
    expect(local.getUint32(22, true)).toBe(big.length);
    // 18:52:30 on 14.10.2026.
    expect(local.getUint16(10, true)).toBe((18 << 11) | (52 << 5) | 15);
    expect(local.getUint16(12, true)).toBe((46 << 9) | (10 << 5) | 14);
  });

  it("writes each file as it is added: its header, then the Blob itself", async () => {
    const { sink, parts, log, written } = recordingSink();
    const zip = new StoredZip(sink);
    const first = new Blob([noise(5000)]);
    await zip.add("a.png", first);
    // Already written: nothing of it waits for the archive to finish.
    expect(log).toEqual(["write 35", "write 5000"]);
    expect(parts[1]).toBe(first);
    expect(written()).toBe(35 + 5000);
    expect(zip.size).toBe(written() + 46 + 5 + 22);
    await zip.add("b.png", new Blob([strToU8("b")]));
    expect(log).toEqual(["write 35", "write 5000", "write 35", "write 1"]);
    const archive = await zip.finish();
    // The directory in one write, then closed.
    expect(log.slice(4)).toEqual([`write ${2 * (46 + 5) + 22}`, "close"]);
    expect(Object.keys(unzipSync(await bytesOf(archive)))).toEqual(["a.png", "b.png"]);
  });

  it("gives an empty archive when nothing is added", async () => {
    const empty = await bytesOf(await new StoredZip(memorySink()).finish());
    expect(empty).toHaveLength(22);
    expect(unzipSync(empty)).toEqual({});
    expect(zipEntries(empty, 1).size).toBe(0);
  });

  it("refuses a file that would take it past its limit, writing nothing of it", async () => {
    const { sink, log } = recordingSink();
    // Room for one file of 100 bytes ("a.png": 30 + 46 + 2 × 5 + 100, + 22).
    const zip = new StoredZip(sink, { limit: 208 });
    await zip.add("a.png", new Blob([noise(100)]));
    expect(zip.size).toBe(208);
    const refused = zip.add("b.png", new Blob([noise(1)]));
    await expect(refused).rejects.toBeInstanceOf(ArchiveTooLarge);
    await expect(refused).rejects.toMatchObject({ limit: 208, bytes: 208 + 30 + 46 + 10 + 1 });
    expect(log).toEqual(["write 35", "write 100"]);
    expect(zip.count).toBe(1);
    // What went in is still a whole archive, within the limit.
    const archive = await zip.finish();
    expect(archive.size).toBe(208);
    expect(Object.keys(unzipSync(await bytesOf(archive)))).toEqual(["a.png"]);
  });

  it("keeps to ZIP's 4 GB whatever the limit asked", async () => {
    // A Blob that says it holds 4 GB (its slices are empty).
    const huge = new Blob([]);
    Object.defineProperty(huge, "size", { value: ZIP_MAX_BYTES });
    const zip = new StoredZip(recordingSink().sink, { limit: 2 ** 40 });
    await expect(zip.add("huge.png", huge)).rejects.toMatchObject({
      name: "ArchiveTooLarge",
      limit: ZIP_MAX_BYTES,
    });
  });

  it("adds nothing when aborted, and drops what it wrote on abort", async () => {
    const sink = memorySink();
    const zip = new StoredZip(sink);
    await zip.add("a.png", new Blob([strToU8("a")]));
    const controller = new AbortController();
    controller.abort();
    await expect(
      zip.add("b.png", new Blob([noise(1000)]), controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(zip.count).toBe(1);
    await zip.abort();
    expect(zip.count).toBe(0);
    // The memory sink holds nothing more, takes nothing after it and makes
    // no archive.
    await sink.write(strToU8("late"));
    await expect(sink.close()).rejects.toMatchObject({ name: "InvalidStateError" });
  });

  it("saves only when not stopped before the close, and says when the close starts", async () => {
    const controller = new AbortController();
    const { sink, log } = recordingSink();
    const zip = new StoredZip(sink);
    await zip.add("a.png", new Blob([strToU8("a")]));
    controller.abort();
    await expect(zip.finish(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(log).not.toContain("close");

    const saved = recordingSink();
    const onSaving = vi.fn(() => saved.log.push("saving"));
    await new StoredZip(saved.sink).finish(new AbortController().signal, onSaving);
    expect(saved.log).toEqual(["write 22", "saving", "close"]);
  });
});
