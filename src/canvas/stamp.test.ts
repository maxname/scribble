import { describe, expect, it } from "vitest";
import {
  parseFrameStamp,
  parseStamp,
  parseStampDate,
  sheetNumber,
  stampCaption,
  stampDate,
  stampValues,
} from "./stamp";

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

  it("numbers by the outline's and the export's rule: a row a few pixels apart is one row", () => {
    const frames = [
      { id: "right", x: 1700, y: 0, width: 1600, height: 1100 },
      { id: "left", x: 0, y: 8, width: 1600, height: 1100 },
      { id: "old" },
    ];
    expect(sheetNumber("left", frames, 0, 0)).toEqual({ n: 1, of: 3 });
    expect(sheetNumber("right", frames, 0, 0)).toEqual({ n: 2, of: 3 });
    expect(sheetNumber("old", frames, 0, 0)).toEqual({ n: 3, of: 3 });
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

  it("reads a frame's stamp with its corner (right unless left); nothing is none", () => {
    expect(parseFrameStamp(null)).toBeNull();
    expect(parseFrameStamp("stamp")).toBeNull();
    expect(parseFrameStamp({})).toEqual({ corner: "right" });
    expect(parseFrameStamp({ corner: "left", line: true, version: "2", odd: 1 })).toEqual({
      corner: "left",
      line: true,
      version: "2",
    });
  });

  it("reads a date typed the Russian way (or ISO), refusing what is not a day", () => {
    expect(parseStampDate("13.10.2026")).toBe("2026-10-13");
    expect(parseStampDate(" 1.2.26 ")).toBe("2026-02-01");
    expect(parseStampDate("2026-10-13")).toBe("2026-10-13");
    expect(parseStampDate("")).toBe("");
    expect(parseStampDate("31.02.2026")).toBeNull();
    expect(parseStampDate("завтра")).toBeNull();
    expect(stampDate(parseStampDate("13.10.2026") || undefined)).toBe("13.10.2026");
  });

  it("captions a picked stamp with its view and the sheet's number", () => {
    const values = stampValues({}, { title: "", project: "", sheet: { n: 1, of: 3 } });
    expect(stampCaption({}, values)).toBe("Полный · лист 1 из 3");
    expect(stampCaption({ line: true }, { ...values, sheet: null })).toBe("Строка");
  });
});
