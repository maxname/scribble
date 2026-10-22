import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { PAGE_SCHEMA } from "./page-schema.ts";
import {
  MAX_FILE_COMPONENTS,
  PROJECT_FILE_VERSION,
  ProjectFileError,
  readProjectArchive,
  summarizeProjectFile,
} from "./project-file.ts";

const FRAME = { id: "f", type: "frame", x: 0, y: 0, width: 400, height: 300, text: "Вход" };
const BLOCK = { id: "a", type: "rect", x: 16, y: 16, width: 96, height: 48, parent: "f" };

// A .scribble file of `version` with these page files.
function file(version: number, pages: unknown[]): Uint8Array {
  const manifest = {
    format: "scribble",
    version,
    exportedAt: "",
    project: { name: "Q4" },
    pages: pages.map((_, index) => ({ name: `P${index + 1}`, file: `pages/${index + 1}.json` })),
    assets: [],
    presets: [],
    colors: [],
  };
  return zipSync({
    "manifest.json": strToU8(JSON.stringify(manifest)),
    ...Object.fromEntries(
      pages.map((page, index) => [`pages/${index + 1}.json`, strToU8(JSON.stringify(page))]),
    ),
  });
}

describe(".scribble versions", () => {
  it("writes version 3", () => {
    expect(PROJECT_FILE_VERSION).toBe(3);
  });

  it("reads a version 1 file: its pages follow schema 0", () => {
    const { manifest, pages } = readProjectArchive(
      file(1, [{ nodes: [{ ...FRAME, frameType: "sequence" }, BLOCK] }, { nodes: [] }]),
    );
    expect(manifest.version).toBe(1);
    expect(pages.map((page) => page.schema)).toEqual([0, 0]);
    expect(pages[0]?.nodes[0]).toMatchObject({ frameType: "sequence" });
  });

  it("reads a version 2 file: each page says its schema (none: 0)", () => {
    const { pages } = readProjectArchive(
      file(2, [{ schema: PAGE_SCHEMA, nodes: [FRAME] }, { nodes: [] }]),
    );
    expect(pages.map((page) => page.schema)).toEqual([PAGE_SCHEMA, 0]);
  });

  it("reads v3 component documents separately, rejects duplicate identities and bounds their count", () => {
    const manifest = {
      format: "scribble",
      version: 3,
      exportedAt: "",
      project: { name: "Portable" },
      pages: [{ id: "page", name: "P", file: "pages/1.json" }],
      components: [{ id: "master", name: "Master", deleted: true, file: "components/1.json" }],
      assets: [],
      presets: [],
      colors: [],
    };
    const zip = (components = manifest.components) =>
      zipSync({
        "manifest.json": strToU8(JSON.stringify({ ...manifest, components })),
        "pages/1.json": strToU8(JSON.stringify({ schema: PAGE_SCHEMA, nodes: [BLOCK] })),
        "components/1.json": strToU8(
          JSON.stringify({ schema: PAGE_SCHEMA, nodes: [{ ...BLOCK, id: "master-block" }] }),
        ),
        "components/2.json": strToU8(JSON.stringify({ schema: PAGE_SCHEMA, nodes: [] })),
      });
    const archive = readProjectArchive(zip());
    expect(archive.pages).toHaveLength(1);
    expect(archive.manifest.pages[0]?.id).toBe("page");
    expect(archive.components?.[0]?.nodes[0]?.id).toBe("master-block");
    expect(archive.manifest.components?.[0]?.deleted).toBe(true);
    expect(() =>
      readProjectArchive(
        zip([
          { id: "same", name: "A", file: "components/1.json", deleted: false },
          { id: "same", name: "B", file: "components/2.json", deleted: false },
        ]),
      ),
    ).toThrowError(expect.objectContaining({ code: "bad_file" }));
    expect(() =>
      readProjectArchive(
        zip(
          Array.from({ length: MAX_FILE_COMPONENTS + 1 }, (_, i) => ({
            id: `c${i}`,
            name: "C",
            file: `components/${i}.json`,
            deleted: false,
          })),
        ),
      ),
    ).toThrowError(expect.objectContaining({ code: "bad_file" }));
  });

  it("refuses a page of a newer schema than this scribble's, and another file version", () => {
    const newer = () => readProjectArchive(file(2, [{ schema: PAGE_SCHEMA + 1, nodes: [] }]));
    expect(newer).toThrowError(ProjectFileError);
    expect(newer).toThrowError(expect.objectContaining({ code: "too_new" }));
    expect(() => readProjectArchive(file(4, [{ nodes: [] }]))).toThrowError(
      expect.objectContaining({ code: "bad_file" }),
    );
    expect(() => readProjectArchive(file(2, [{ schema: -1, nodes: [] }]))).toThrowError(
      expect.objectContaining({ code: "bad_file" }),
    );
  });

  // The browser's import dialog: what the import will make of either.
  it("summarizes either version as the import converts it", () => {
    const pages = [
      { nodes: [{ ...FRAME, frameType: "sequence" }, BLOCK, { ...FRAME, id: "g" }] },
      { nodes: [{ ...BLOCK, icons: ["i1"] }] },
    ];
    const v1 = readProjectArchive(file(1, pages));
    const v2 = readProjectArchive(
      file(
        2,
        pages.map((page) => ({ schema: PAGE_SCHEMA, ...page })),
      ),
    );
    const summary = { name: "Q4", pages: 2, frames: 2, icons: 0, missingIcons: 1 };
    expect(summarizeProjectFile(v1.manifest, v1.pages)).toEqual(summary);
    expect(summarizeProjectFile(v2.manifest, v2.pages)).toEqual(summary);
  });
});
