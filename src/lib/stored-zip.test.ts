import { strToU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { zipEntries } from "../../shared/zip.ts";
import { crc32, StoredZip } from "./stored-zip";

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

describe("StoredZip", () => {
  it("stores the files as they are, readable by fflate and by our reader", async () => {
    const big = noise(2.5 * 1024 * 1024); // checksummed in several slices
    const small = strToU8("png");
    const zip = new StoredZip(new Date(2026, 9, 14, 18, 52, 30));
    await zip.add("Страница 1/Схема.png", new Blob([big]));
    await zip.add("plain.png", new Blob([small]));
    expect(zip.count).toBe(2);
    const archive = zip.finish();
    expect(archive.type).toBe("application/zip");
    const bytes = await bytesOf(archive);

    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(["Страница 1/Схема.png", "plain.png"]);
    expect(same(files["Страница 1/Схема.png"], big)).toBe(true);
    expect(files["plain.png"]).toEqual(small);

    const entries = zipEntries(bytes, 10);
    const first = entries.get("Страница 1/Схема.png");
    expect(first).toMatchObject({ method: 0, size: big.length, compressedSize: big.length });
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

  it("starts empty again once finished", async () => {
    const zip = new StoredZip();
    await zip.add("a.png", new Blob([strToU8("a")]));
    zip.finish();
    expect(zip.count).toBe(0);
    const empty = await bytesOf(zip.finish());
    expect(empty).toHaveLength(22);
    expect(unzipSync(empty)).toEqual({});
  });

  it("adds nothing when aborted, and drops what it has on clear", async () => {
    const zip = new StoredZip();
    await zip.add("a.png", new Blob([strToU8("a")]));
    const controller = new AbortController();
    controller.abort();
    await expect(
      zip.add("b.png", new Blob([noise(1000)]), controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(zip.count).toBe(1);
    zip.clear();
    expect(zip.count).toBe(0);
    expect(unzipSync(await bytesOf(zip.finish()))).toEqual({});
  });
});
