import { describe, expect, it } from "vitest";
import {
  autoHeight,
  noteByline,
  parseNote,
  STICKER_MIN_HEIGHT,
  stickerOutline,
  stickerTextBox,
  stickerTie,
} from "./sticker";

const box = { x: 0, y: 0, width: 206, height: 172 };

describe("parseNote", () => {
  it("keeps what is valid and falls back to a yellow M sticker", () => {
    expect(parseNote(null)).toEqual({ color: "yellow", size: "m" });
    expect(
      parseNote({
        color: "blue",
        size: "auto",
        large: true,
        author: { id: "u1", name: "Ирина К." },
        at: "2026-10-13T10:12:00Z",
        print: true,
        attached: "n1",
        junk: 1,
      }),
    ).toEqual({
      color: "blue",
      size: "auto",
      large: true,
      author: { id: "u1", name: "Ирина К." },
      at: "2026-10-13T10:12:00Z",
      print: true,
      attached: "n1",
    });
    expect(parseNote({ color: "red", size: 3, at: "not a date", author: { id: 5 } })).toEqual({
      color: "yellow",
      size: "m",
    });
  });
});

describe("layout", () => {
  it("cuts the folded corner off the outline", () => {
    const outline = stickerOutline(box);
    expect(outline).toHaveLength(5);
    expect(outline).toContainEqual({ x: 206, y: 148 });
    expect(outline).toContainEqual({ x: 182, y: 172 });
  });

  it("leaves room for the footer and the agent's label", () => {
    const author = { id: "u1", name: "Ирина К." };
    expect(stickerTextBox(box, { color: "yellow", size: "m" })).toEqual({
      x: 14,
      y: 12,
      width: 178,
      height: 150,
    });
    expect(stickerTextBox(box, { color: "yellow", size: "m", author }).height).toBe(122);
    expect(stickerTextBox(box, { color: "yellow", size: "m", agent: true }).y).toBe(32);
    expect(autoHeight({ color: "yellow", size: "auto" }, 10)).toBe(STICKER_MIN_HEIGHT);
    expect(autoHeight({ color: "yellow", size: "auto", author }, 200)).toBe(250);
  });

  it("ties the sticker to the element on the side facing it", () => {
    const tie = stickerTie(
      { x: 300, y: 0, width: 200, height: 100 },
      { x: 0, y: 0, width: 100, height: 60 },
    );
    expect(tie.from.x).toBe(300);
    expect(tie.to).toEqual({ x: 100, y: 30 });
  });
});

describe("noteByline", () => {
  it("says who wrote it and when, «Вы» for one's own", () => {
    const now = new Date(2026, 9, 14, 12).getTime();
    const note = {
      color: "yellow" as const,
      size: "m" as const,
      author: { id: "u1", name: "Ирина К." },
      at: new Date(2026, 9, 13, 18, 40).toISOString(),
    };
    expect(noteByline(note, "u2", now)).toBe("Ирина К. · вчера");
    expect(noteByline(note, "u1", now)).toBe("Вы · вчера");
  });
});
