import { describe, expect, it } from "vitest";
import {
  fitToolbar,
  guessWidth,
  reachesCorner,
  TOOLBAR_METRICS,
  type ToolbarSlot,
  toolbarWidth,
} from "./toolbar-fit";

// The page's bar, as the toolbar builds it (every control 32 px, «100%»
// 60): the tools and «+ Вставить» in one group, then undo/redo, zoom and
// «Экспорт».
const SLOTS: ToolbarSlot[] = [
  { id: "select", group: "tools", priority: Number.POSITIVE_INFINITY },
  { id: "frame", group: "tools", priority: 63 },
  { id: "rect", group: "tools", priority: 66 },
  { id: "ellipse", group: "tools", priority: 62 },
  { id: "triangle", group: "tools", priority: 61 },
  { id: "line", group: "tools", priority: 65 },
  { id: "sticker", group: "tools", priority: 60 },
  { id: "insert", group: "tools", priority: 64 },
  { id: "undo", group: "history", unit: "history", priority: 20 },
  { id: "redo", group: "history", unit: "history", priority: 20 },
  { id: "zoom-out", group: "zoom", unit: "zoom", priority: 10 },
  { id: "zoom", group: "zoom", unit: "zoom", priority: 10 },
  { id: "zoom-in", group: "zoom", unit: "zoom", priority: 10 },
  { id: "export", group: "export", priority: 30 },
];
const width = (id: string) => guessWidth(id);

describe("guessWidth", () => {
  it("is 32 for every icon control, 60 for the zoom", () => {
    expect(guessWidth("tool:rect")).toBe(32);
    expect(guessWidth("insert")).toBe(32);
    expect(guessWidth("export")).toBe(32);
    expect(guessWidth("zoom")).toBe(60);
  });

  it("grows with the words of a diagram's tool", () => {
    // 7 + 16 icon + 6 + 8 letters × 7 + 9.
    expect(guessWidth("seq:participant", "Участник")).toBe(94);
    expect(guessWidth("er:link", "Связь колонок")).toBeGreaterThan(
      guessWidth("er:table", "Таблица"),
    );
  });
});

describe("toolbarWidth", () => {
  it("adds controls, gaps, separators and the bar's padding", () => {
    // 8 in the tools' group, 2 history, 3 zoom, «Экспорт»; 3 separators.
    const controls = 8 * 32 + 2 * 32 + 32 + 60 + 32 + 32;
    expect(toolbarWidth(SLOTS, width, new Set())).toBe(10 + controls + 3 * 9 + (14 + 3 - 1) * 2);
  });

  it("counts «⋯» and its separator once something is in the menu", () => {
    const all = toolbarWidth(SLOTS, width, new Set());
    const hidden = new Set(["zoom-out", "zoom", "zoom-in"]);
    // −3 controls and their separator, + «⋯» and its separator.
    expect(toolbarWidth(SLOTS, width, hidden)).toBe(all - (32 + 60 + 32) - 3 * 2 + 32 + 2);
  });

  it("counts «⋯» when the menu is there anyway, once", () => {
    const all = toolbarWidth(SLOTS, width, new Set());
    // + «⋯», its separator and the gaps round them.
    expect(toolbarWidth(SLOTS, width, new Set(), TOOLBAR_METRICS, true)).toBe(all + 32 + 9 + 2 * 2);
    const hidden = new Set(["zoom-out", "zoom", "zoom-in"]);
    expect(toolbarWidth(SLOTS, width, hidden, TOOLBAR_METRICS, true)).toBe(
      toolbarWidth(SLOTS, width, hidden),
    );
  });
});

describe("fitToolbar", () => {
  const full = toolbarWidth(SLOTS, width, new Set());

  it("keeps everything when it fits", () => {
    expect(fitToolbar(SLOTS, width, full).size).toBe(0);
  });

  it("makes room for a menu that is there anyway", () => {
    expect(fitToolbar(SLOTS, width, full, TOOLBAR_METRICS, true).size).toBeGreaterThan(0);
    const room = toolbarWidth(SLOTS, width, new Set(), TOOLBAR_METRICS, true);
    expect(fitToolbar(SLOTS, width, room, TOOLBAR_METRICS, true).size).toBe(0);
  });

  it("sends zoom first, whole", () => {
    expect([...fitToolbar(SLOTS, width, full - 1)]).toEqual(["zoom-out", "zoom", "zoom-in"]);
  });

  it("then undo and redo, then «Экспорт», then the rarer tools", () => {
    const at = (available: number) => fitToolbar(SLOTS, width, available);
    // A 768 px window: the canvas is 519 px, less the gutters.
    expect([...at(503)].sort()).toEqual(["zoom", "zoom-in", "zoom-out"]);
    expect([...at(400)].sort()).toEqual(["redo", "undo", "zoom", "zoom-in", "zoom-out"]);
    expect(at(340).has("export")).toBe(true);
    expect(at(340).has("sticker")).toBe(false);
    const narrow = at(300);
    expect(narrow.has("sticker")).toBe(true);
    expect(narrow.has("insert")).toBe(false);
    expect(narrow.has("rect")).toBe(false);
  });

  it("then the rest, never the pointer", () => {
    const hidden = fitToolbar(SLOTS, width, 150);
    expect(hidden.has("sticker")).toBe(true);
    expect(hidden.has("triangle")).toBe(true);
    expect(hidden.has("insert")).toBe(true);
    expect(hidden.has("select")).toBe(false);
    expect(toolbarWidth(SLOTS, width, hidden)).toBeLessThanOrEqual(150);
  });

  it("keeps the active tool", () => {
    const pinned = SLOTS.map((slot) =>
      slot.id === "sticker" ? { ...slot, priority: Number.POSITIVE_INFINITY } : slot,
    );
    const hidden = fitToolbar(pinned, width, 200);
    expect(hidden.has("sticker")).toBe(false);
    expect(hidden.has("triangle")).toBe(true);
  });

  it("stops when only what never goes is left", () => {
    const hidden = fitToolbar(SLOTS, width, 10);
    expect(hidden.size).toBe(SLOTS.length - 1);
    expect(hidden.has("select")).toBe(false);
  });

  it("goes by position among equal priorities, the later first", () => {
    const slots: ToolbarSlot[] = [
      { id: "a", group: "g", priority: 1 },
      { id: "b", group: "g", priority: 1 },
    ];
    expect([...fitToolbar(slots, () => 100, 160)]).toEqual(["b"]);
  });
});

describe("reachesCorner", () => {
  it("is true when the centred bar runs into the bubble's corner", () => {
    expect(reachesCorner(952, 600, 66)).toBe(false);
    expect(reachesCorner(519, 450, 66)).toBe(true);
  });
});
