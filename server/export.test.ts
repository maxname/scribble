import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  pageFileSchema,
  projectFileName,
  projectManifestSchema,
  summarizeProjectFile,
} from "../shared/project-file.ts";
import { buildProjectFile } from "./export.ts";

describe("buildProjectFile", () => {
  it("writes a manifest, page files and icons that read back", () => {
    const zip = buildProjectFile(
      {
        name: "Q4 roadmap",
        pages: [
          {
            name: "Page 1",
            nodes: [
              { id: "f", type: "frame", x: 0, y: 0, width: 100, height: 100 },
              { id: "a", type: "rect", x: 0, y: 0, width: 10, height: 10, icons: ["i1", "gone"] },
            ],
          },
          { name: "Empty", nodes: [] },
        ],
        assets: [
          { id: "i1", name: "pg.svg", mime: "image/svg+xml", data: new Uint8Array([60, 115]) },
        ],
        presets: [{ name: "Service", style: { fillColor: "#e6eefb" } }],
        colors: ["#1e3a6e80"],
      },
      new Date("2026-10-08T12:00:00Z"),
    );
    const files = unzipSync(zip);
    const manifest = projectManifestSchema.parse(
      JSON.parse(strFromU8(files["manifest.json"] as Uint8Array)),
    );
    expect(manifest.pages.map((page) => page.name)).toEqual(["Page 1", "Empty"]);
    expect(files["icons/i1.svg"]).toEqual(new Uint8Array([60, 115]));
    const pages = manifest.pages.map((page) =>
      pageFileSchema.parse(JSON.parse(strFromU8(files[page.file] as Uint8Array))),
    );
    expect(summarizeProjectFile(manifest, pages)).toEqual({
      name: "Q4 roadmap",
      pages: 2,
      frames: 1,
      icons: 1,
      missingIcons: 1,
    });
  });

  it("names the file after the project", () => {
    expect(projectFileName("Q4 roadmap")).toBe("q4-roadmap.scribble");
    expect(projectFileName("ИАС ПД / схема")).toBe("иас-пд-схема.scribble");
    expect(projectFileName("!!!")).toBe("project.scribble");
  });
});
