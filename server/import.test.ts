import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildProjectFile } from "./export.ts";
import { readProjectFile } from "./import.ts";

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
});
