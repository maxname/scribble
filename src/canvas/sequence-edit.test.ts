import { describe, expect, it } from "vitest";
import { layoutSequence, parseSequence, SEQ_EMPTY } from "./sequence";
import {
  boundaryY,
  EMPTY_HEAD,
  emptyCardArea,
  emptyPlace,
  gapAt,
  gripPlace,
  headGaps,
  headSlot,
  MESSAGE_NUMBER,
  type MessageDraft,
  messageLabelAnchor,
  messageWordsAnchor,
  settleDraft,
  slotX,
} from "./sequence-edit";

const settings = parseSequence({
  participants: [
    { id: "u", name: "Клиент", kind: "actor", tone: "orange" },
    { id: "api", name: "Order API", kind: "service", tone: "blue" },
    { id: "db", name: "Postgres", kind: "database", tone: "green" },
  ],
  items: [
    { type: "message", id: "m1", from: "u", to: "api", text: "POST /pay", kind: "sync" },
    { type: "start", id: "f", op: "alt", text: "ok" },
    { type: "message", id: "m2", from: "api", to: "db", text: "INSERT", kind: "sync" },
    { type: "end", id: "x" },
    { type: "message", id: "m3", from: "api", to: "api", text: "log()", kind: "sync" },
  ],
});
const layout = layoutSequence(settings, { x: 0, y: 0 });
// Heads at 94, 314 and 534, 140 wide: 24–164, 244–384, 464–604.

describe("an empty diagram", () => {
  it("shows its first participant's place and the card's room right of it", () => {
    const place = emptyPlace({ x: 0, y: 0 }, SEQ_EMPTY);
    expect(place.head).toEqual({ x: 94 - 70, y: 16, ...EMPTY_HEAD });
    expect(place.lifeline).toEqual({ x: 94, top: 100, bottom: SEQ_EMPTY.height - 16 });
    const card = emptyCardArea({ x: 0, y: 0 }, SEQ_EMPTY);
    expect(card.x).toBeGreaterThan(place.head.x + place.head.width);
    expect(card.x + card.width).toBe(SEQ_EMPTY.width - 24);
    expect(card.width).toBeGreaterThanOrEqual(380);
  });
});

describe("a new participant between heads", () => {
  it("is offered in each gap and right of the last head", () => {
    const gaps = headGaps(layout);
    expect(gaps.map((gap) => [gap.index, gap.x])).toEqual([
      [1, 204],
      [2, 424],
      [3, 616],
    ]);
  });

  it("goes where the pointer is in the heads' band", () => {
    expect(gapAt(layout, { x: 200, y: 40 })?.index).toBe(1);
    expect(gapAt(layout, { x: 430, y: 40 })?.index).toBe(2);
    expect(gapAt(layout, { x: 610, y: 40 })?.index).toBe(3);
    // On a head, below the heads, past the diagram's edge: none.
    expect(gapAt(layout, { x: 314, y: 40 })).toBeNull();
    expect(gapAt(layout, { x: 200, y: 200 })).toBeNull();
    expect(gapAt(layout, { x: 640, y: 40 })).toBeNull();
  });
});

describe("a head dragged elsewhere", () => {
  it("lands in the slot by the lifelines left of it", () => {
    expect(headSlot(layout, 10)).toBe(0);
    expect(headSlot(layout, 200)).toBe(1);
    expect(headSlot(layout, 400)).toBe(2);
    expect(headSlot(layout, 900)).toBe(3);
    expect([0, 1, 2, 3].map((slot) => slotX(layout, slot))).toEqual([-16, 204, 424, 644]);
  });
});

describe("items dragged by their grip", () => {
  it("have the grip left of them", () => {
    const m2 = layout.messages.find((m) => m.item.id === "m2");
    expect(gripPlace(layout, "m2")).toEqual({
      x: Math.min(m2?.x1 ?? 0, m2?.x2 ?? 0) - 16,
      y: (m2?.y ?? 0) - 10,
    });
    const fragment = layout.fragments[0];
    expect(gripPlace(layout, "f")).toEqual({
      x: (fragment?.box.x ?? 0) - 12,
      y: (fragment?.box.y ?? 0) + 21,
    });
    expect(gripPlace(layout, "x")).toBeNull();
  });

  it("are dropped at the top of a row, or after the last", () => {
    expect(boundaryY(layout, 0)).toBe(layout.rows[0]?.top);
    expect(boundaryY(layout, 2)).toBe(layout.rows[2]?.top);
    expect(boundaryY(layout, 5)).toBe(layout.rows[4]?.bottom);
  });
});

describe("words in place", () => {
  it("sit over the arrow, or right of a call to itself", () => {
    const m1 = layout.messages.find((m) => m.item.id === "m1");
    const m3 = layout.messages.find((m) => m.item.id === "m3");
    if (!m1 || !m3) throw new Error("laid out");
    expect(messageLabelAnchor(m1)).toEqual({
      x: (m1.x1 + m1.x2) / 2,
      y: m1.y - 16,
      align: "center",
    });
    expect(messageLabelAnchor(m3)).toEqual({ x: m3.x1 + 54, y: m3.y + 11, align: "left" });
    // The field typing the words leaves the number before them.
    expect(messageWordsAnchor(m1).x).toBe(messageLabelAnchor(m1).x + MESSAGE_NUMBER.room / 2);
    expect(messageWordsAnchor(m3).x).toBe(m3.x1 + 54 + MESSAGE_NUMBER.room);
  });
});

describe("a pulled message", () => {
  const draft: MessageDraft = { from: "db", to: "u", index: 3, text: "  rows ", kind: "async" };

  it("is written by Enter at its place, with its words and type", () => {
    const next = settleDraft(settings, draft, "commit", "new");
    expect(next.items.map((item) => item.id)).toEqual(["m1", "f", "m2", "new", "x", "m3"]);
    expect(next.items[3]).toEqual({
      type: "message",
      id: "new",
      from: "db",
      to: "u",
      text: "rows",
      kind: "async",
    });
  });

  it("is dropped by Esc: nothing changes", () => {
    expect(settleDraft(settings, draft, "cancel", "new")).toBe(settings);
  });

  it("is dropped when an end is gone meanwhile", () => {
    expect(settleDraft(settings, { ...draft, from: "gone" }, "commit", "new")).toBe(settings);
  });
});
