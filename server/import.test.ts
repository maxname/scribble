import { Inflate, strFromU8, strToU8, zipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_MANIFEST_BYTES,
  MAX_PAGE_FILE_BYTES,
  MAX_UNPACKED_BYTES,
} from "../shared/project-file.ts";
import { MAX_PAGES } from "./db/pages.ts";
import { buildProjectFile } from "./export.ts";
import { readProjectFile, unpackProjectFile } from "./import.ts";

const MiB = 1024 * 1024;

const manifest = (pages: string[]) =>
  strToU8(
    JSON.stringify({
      format: "scribble",
      version: 1,
      exportedAt: "",
      project: { name: "Q4" },
      pages: pages.map((file, index) => ({ name: `P${index + 1}`, file })),
      assets: [],
      presets: [],
      colors: [],
    }),
  );
const EMPTY_PAGE = strToU8(JSON.stringify({ nodes: [] }));

// Where `name` sits in the archive: its central directory record and data.
function locate(zip: Uint8Array, name: string) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let end = zip.length - 22;
  while (view.getUint32(end, true) !== 0x06054b50) end--;
  let record = view.getUint32(end + 16, true);
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    const length = view.getUint16(record + 28, true);
    if (strFromU8(zip.subarray(record + 46, record + 46 + length)) === name) {
      const local = view.getUint32(record + 42, true);
      const data = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      return { view, record, data, compressed: view.getUint32(record + 20, true) };
    }
    record += 46 + length + view.getUint16(record + 30, true) + view.getUint16(record + 32, true);
  }
  throw new Error(`${name} is not in the archive`);
}

// The central directory says `name` unpacks to `size` bytes.
function declare(zip: Uint8Array, name: string, size: number): Uint8Array {
  const { view, record } = locate(zip, name);
  view.setUint32(record + 24, size, true);
  return zip;
}

// `name`'s compressed data overwritten with garbage: inflating it would fail,
// so a reader that gets past it never inflated it.
function spoil(zip: Uint8Array, name: string): Uint8Array {
  const { data, compressed } = locate(zip, name);
  zip.fill(0xff, data, data + compressed);
  return zip;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("readProjectFile", () => {
  it("reads back what the export writes", () => {
    const file = readProjectFile(
      buildProjectFile({
        name: "Q4",
        pages: [{ name: "P", nodes: [{ id: "a", type: "rect", x: 0, y: 0, width: 1, height: 1 }] }],
        assets: [{ id: "i1", name: "x.png", mime: "image/png", data: new Uint8Array([1, 2]) }],
        presets: [],
        colors: [],
      }),
    );
    expect(file.manifest.project.name).toBe("Q4");
    expect(file.pages[0]?.nodes[0]).toMatchObject({ id: "a", type: "rect" });
    expect(file.assets.get("i1")).toEqual(new Uint8Array([1, 2]));
  });

  it.each([
    ["not a zip", new Uint8Array([1, 2, 3])],
    ["no manifest", zipSync({ "a.txt": strToU8("x") })],
    [
      "another version",
      zipSync({
        "manifest.json": strToU8(
          JSON.stringify({
            format: "scribble",
            version: 99,
            exportedAt: "",
            project: { name: "x" },
          }),
        ),
      }),
    ],
  ])("refuses %s", (_, bytes) => {
    expect(() => readProjectFile(bytes)).toThrow(expect.objectContaining({ code: "bad_file" }));
  });

  it("ignores entries the manifest does not list, without inflating them", () => {
    // The audit's probe: a valid empty page and 16 MiB more on the side.
    const zip = spoil(
      zipSync({
        "manifest.json": manifest(["pages/1.json"]),
        "pages/1.json": EMPTY_PAGE,
        "extra.bin": new Uint8Array(16 * MiB),
      }),
      "extra.bin",
    );
    // A version 1 file: its pages follow page schema 0.
    expect(readProjectFile(zip).pages).toEqual([{ schema: 0, nodes: [] }]);
  });

  it.each([
    ["the manifest", "manifest.json", MAX_MANIFEST_BYTES + 1],
    ["a page", "pages/1.json", MAX_PAGE_FILE_BYTES + 1],
  ])("refuses %s declared over its limit before inflating it", (_, path, size) => {
    const zip = zipSync({
      "manifest.json": manifest(["pages/1.json"]),
      "pages/1.json": EMPTY_PAGE,
    });
    expect(() => readProjectFile(spoil(declare(zip, path, size), path))).toThrow(
      expect.objectContaining({ code: "unpacked_too_large" }),
    );
  });

  it("refuses pages that add up to more than the total limit", () => {
    const files = Array.from({ length: 9 }, (_, index) => `pages/${index + 1}.json`);
    const zip = zipSync({
      "manifest.json": manifest(files),
      ...Object.fromEntries(files.map((file) => [file, EMPTY_PAGE])),
    });
    const each = Math.ceil(MAX_UNPACKED_BYTES / files.length) + 1;
    expect(each).toBeLessThanOrEqual(MAX_PAGE_FILE_BYTES);
    for (const file of files) spoil(declare(zip, file, each), file);
    expect(() => readProjectFile(zip)).toThrow(
      expect.objectContaining({ code: "unpacked_too_large" }),
    );
  });

  it("stops inflating an entry as soon as it outgrows its declared size", () => {
    // 64 MiB of spaces (valid JSON around them) that claim to be 100 bytes.
    const page = new Uint8Array(64 * MiB).fill(0x20);
    page.set(strToU8('{"nodes":[]}'));
    const zip = declare(
      zipSync({ "manifest.json": manifest(["pages/1.json"]), "pages/1.json": page }),
      "pages/1.json",
      100,
    );
    const push = vi.spyOn(Inflate.prototype, "push");
    expect(() => readProjectFile(zip)).toThrow(
      expect.objectContaining({ code: "bad_file", message: expect.stringMatching(/larger than/) }),
    );
    // The manifest, then the page's first slice: nowhere near all of it.
    expect(push.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it("refuses an entry smaller than it says", () => {
    const zip = zipSync({
      "manifest.json": manifest(["pages/1.json"]),
      "pages/1.json": EMPTY_PAGE,
    });
    expect(() => readProjectFile(declare(zip, "pages/1.json", 1024))).toThrow(
      expect.objectContaining({ code: "bad_file" }),
    );
  });

  it("refuses a file with more pages than a project may hold", () => {
    const files = (count: number) =>
      Array.from({ length: count }, (_, index) => `pages/${index + 1}.json`);
    const zip = (count: number) =>
      zipSync({
        "manifest.json": manifest(files(count)),
        ...Object.fromEntries(files(count).map((file) => [file, EMPTY_PAGE])),
      });
    expect(readProjectFile(zip(MAX_PAGES)).pages).toHaveLength(MAX_PAGES);
    expect(() => readProjectFile(zip(MAX_PAGES + 1))).toThrow(
      expect.objectContaining({ code: "bad_file" }),
    );
  });

  it("refuses a manifest listing one file twice", () => {
    const zip = zipSync({
      "manifest.json": manifest(["pages/1.json", "pages/1.json"]),
      "pages/1.json": EMPTY_PAGE,
    });
    expect(() => readProjectFile(zip)).toThrow(expect.objectContaining({ code: "bad_file" }));
  });
});

describe("unpackProjectFile", () => {
  const file = () =>
    buildProjectFile({
      name: "Q4",
      pages: [{ name: "P", nodes: [{ id: "a", type: "rect", x: 0, y: 0, width: 1, height: 1 }] }],
      assets: [{ id: "i1", name: "x.png", mime: "image/png", data: new Uint8Array([1, 2]) }],
      presets: [],
      colors: [],
    });

  it("unpacks a file off the main thread", async () => {
    const unpacked = await unpackProjectFile(file());
    expect(unpacked.manifest.project.name).toBe("Q4");
    expect(unpacked.pages[0]?.nodes[0]).toMatchObject({ id: "a", type: "rect" });
    expect(unpacked.assets.get("i1")).toEqual(new Uint8Array([1, 2]));
  });

  it("passes the reader's errors on", async () => {
    await expect(unpackProjectFile(new Uint8Array([1, 2, 3]))).rejects.toMatchObject({
      code: "bad_file",
    });
    const huge = declare(file(), "pages/1.json", MAX_PAGE_FILE_BYTES + 1);
    await expect(unpackProjectFile(huge)).rejects.toMatchObject({ code: "unpacked_too_large" });
  });

  it("gives up on a file that takes too long or too much memory", async () => {
    await expect(unpackProjectFile(file(), { timeoutMs: 1 })).rejects.toMatchObject({
      code: "unpacked_too_large",
    });
    // ~10 MB of nodes do not fit in a 16 MB heap. (Far smaller heaps crash
    // V8 before the worker starts.)
    const nodes = Array.from({ length: 20_000 }, (_, i) => ({
      id: `n${i}`,
      text: "x".repeat(500),
    }));
    const big = zipSync({
      "manifest.json": manifest(["pages/1.json"]),
      "pages/1.json": strToU8(JSON.stringify({ nodes })),
    });
    await expect(unpackProjectFile(big, { heapMb: 16 })).rejects.toMatchObject({
      code: "unpacked_too_large",
    });
  });
});
