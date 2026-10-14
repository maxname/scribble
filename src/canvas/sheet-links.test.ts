import { describe, expect, it } from "vitest";
import { jumpDirection, parseLineSheetLink, parseSheetLink } from "./sheet-links";
import { projectSheets, sheetLabel } from "./stamp";

describe("links between sheets", () => {
  it("numbers the project's sheets, this page's live ones in reading order", () => {
    const pages = [
      { id: "p1", frames: [{ id: "a", name: "Контуры" }] },
      { id: "p2", frames: [{ id: "old", name: "Устарело" }] },
      { id: "p3", frames: [{ id: "c", name: "Дашборды" }] },
    ];
    const live = [
      { id: "b2", name: "Витрины", x: 900, y: 0 },
      { id: "b1", name: "Хранилище", x: 0, y: 0 },
    ];
    const sheets = projectSheets(pages, "p2", live);
    expect(sheets.map((sheet) => [sheet.frameId, sheet.n])).toEqual([
      ["a", 1],
      ["b1", 2],
      ["b2", 3],
      ["c", 4],
    ]);
    expect(sheetLabel(sheets[3] as never)).toBe("Лист 4 · Дашборды");
  });

  it("reads links and points a jump out from its end", () => {
    expect(parseSheetLink({ page: "p", frame: "f", junk: 1 })).toEqual({ page: "p", frame: "f" });
    expect(parseSheetLink({ page: "p" })).toBeNull();
    expect(parseLineSheetLink({ page: "p", frame: "f", end: "start" })?.end).toBe("start");
    const path = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: -80 },
    ];
    expect(jumpDirection(path, "end")).toEqual({ x: 0, y: -1 });
    expect(jumpDirection(path, "start")).toEqual({ x: -1, y: 0 });
  });
});
