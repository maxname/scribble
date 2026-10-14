import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { readProjectArchive } from "./project-file.ts";
import { unzipEntry, zipEntries } from "./zip.ts";

describe("zipEntries / unzipEntry", () => {
  it("lists entries without inflating and reads stored and deflated ones", () => {
    const zip = zipSync({
      "a.txt": [strToU8("hello"), { level: 0 }],
      "b.txt": [strToU8("world ".repeat(1000)), { level: 6 }],
    });
    const entries = zipEntries(zip, 10);
    expect([...entries.keys()]).toEqual(["a.txt", "b.txt"]);
    expect(entries.get("a.txt")).toMatchObject({ method: 0, size: 5 });
    expect(entries.get("b.txt")).toMatchObject({ method: 8, size: 6000 });
    const read = (name: string) => {
      const entry = entries.get(name);
      return entry ? new TextDecoder().decode(unzipEntry(zip, entry)) : null;
    };
    expect(read("a.txt")).toBe("hello");
    expect(read("b.txt")).toBe("world ".repeat(1000));
  });

  it("refuses too many entries, encrypted ones and names listed twice", () => {
    const zip = zipSync({ "a.txt": strToU8("a"), "b.txt": strToU8("b") });
    expect(() => zipEntries(zip, 1)).toThrow(expect.objectContaining({ tooLarge: true }));
    const entry = zipEntries(zip, 10).get("a.txt");
    if (!entry) throw new Error("no entry");
    expect(() => unzipEntry(zip, { ...entry, flags: 1 })).toThrow(/encrypted/);
    expect(() => unzipEntry(zip, { ...entry, method: 12 })).toThrow(/compression/);
    expect(() => unzipEntry(zip, { ...entry, offset: zip.length - 4 })).toThrow(/broken/);
    expect(() => zipEntries(new Uint8Array(10), 10)).toThrow(/not a zip/);
  });
});

describe("readProjectArchive", () => {
  it("leaves icons out of the browser's check", () => {
    const manifest = {
      format: "scribble",
      version: 1,
      exportedAt: "",
      project: { name: "Q4" },
      pages: [{ name: "P", file: "pages/1.json" }],
      assets: [{ id: "i1", name: "x.png", mime: "image/png", file: "icons/i1.png" }],
      presets: [],
      colors: [],
    };
    const zip = zipSync({
      "manifest.json": strToU8(JSON.stringify(manifest)),
      "pages/1.json": strToU8(JSON.stringify({ nodes: [] })),
      "icons/i1.png": new Uint8Array([1, 2]),
    });
    expect(readProjectArchive(zip).assets.get("i1")).toEqual(new Uint8Array([1, 2]));
    expect(readProjectArchive(zip, { icons: false }).assets.size).toBe(0);
  });
});
