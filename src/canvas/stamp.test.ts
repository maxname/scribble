import { describe, expect, it } from "vitest";
import { parseStamp, sheetNumber, stampDate, stampValues } from "./stamp";

describe("stamp", () => {
  it("keeps known fields, a date only as yyyy-mm-dd", () => {
    expect(
      parseStamp({ title: "  Схема  ", status: "approved", date: "13.10.2026", line: true, x: 1 }),
    ).toEqual({ title: "Схема", status: "approved", line: true });
    expect(parseStamp({ date: "2026-10-13", status: "odd" })).toEqual({ date: "2026-10-13" });
    expect(stampDate("2026-10-13")).toBe("13.10.2026");
  });

  it("numbers sheets across pages, this page's frames in reading order", () => {
    const frames = [
      { id: "b", x: 1000, y: 0 },
      { id: "c", x: 0, y: 900 },
      { id: "a", x: 0, y: 0 },
    ];
    expect(sheetNumber("a", frames, 2, 1)).toEqual({ n: 3, of: 6 });
    expect(sheetNumber("c", frames, 2, 1)).toEqual({ n: 5, of: 6 });
    expect(sheetNumber("x", frames, 0, 0)).toBeNull();
  });

  it("falls back to the frame's and the project's names", () => {
    const values = stampValues(
      { version: "1.4" },
      { title: "Принципиальная схема", project: "ИС ПАД", sheet: { n: 1, of: 3 } },
    );
    expect(values).toMatchObject({
      title: "Принципиальная схема",
      project: "ИС ПАД",
      version: "1.4",
    });
  });
});
