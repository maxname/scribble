import { describe, expect, it } from "vitest";
import type { Project } from "@/api/types";
import { cardThumbs, coverFrameId, dotFor, projectFrames, zoneAt } from "./thumbnails";

const frame = (id: string) => ({ id, name: id.toUpperCase(), aspect: 2, shapes: [] });
const project = (
  pages: Project["pages"],
  cover: string | null = null,
): Pick<Project, "pages" | "coverFrameId"> => ({ pages, coverFrameId: cover });

describe("card thumbnails", () => {
  const pages: Project["pages"] = [
    {
      id: "p1",
      name: "Page 1",
      preview: { aspect: 1, shapes: [], frames: [frame("a"), frame("b")] },
    },
    { id: "p2", name: "Page 2", preview: { aspect: 1, shapes: [], frames: [frame("c")] } },
  ];

  it("lists frames of all pages in order and picks the cover", () => {
    expect(projectFrames(project(pages)).map((f) => [f.pageName, f.frameId])).toEqual([
      ["Page 1", "a"],
      ["Page 1", "b"],
      ["Page 2", "c"],
    ]);
    expect(cardThumbs(project(pages, "c"))).toMatchObject({
      kind: "frames",
      cover: 2,
      pageCount: 2,
    });
    expect(coverFrameId(project(pages, "gone"))).toBe("a");
  });

  it("falls back to the first page's content, then to empty", () => {
    const shape = { k: "r" as const, x: 0, y: 0, w: 1, h: 1, fill: null, stroke: "#000000" };
    expect(
      cardThumbs(
        project([{ id: "p", name: "P", preview: { aspect: 1, shapes: [shape], frames: [] } }]),
      ),
    ).toMatchObject({ kind: "page", pageId: "p" });
    expect(cardThumbs(project([{ id: "p", name: "P", preview: null }]))).toEqual({ kind: "empty" });
  });

  it("maps the pointer to equal zones and many frames to eight dots", () => {
    expect(zoneAt(0, 300, 3)).toBe(0);
    expect(zoneAt(150, 300, 3)).toBe(1);
    expect(zoneAt(300, 300, 3)).toBe(2);
    expect(dotFor(2, 5)).toBe(2);
    expect(dotFor(13, 14)).toBe(7);
    expect(dotFor(0, 14)).toBe(0);
  });
});
