import { describe, expect, it } from "vitest";
import {
  fitToolbar,
  reachesCorner,
  TOOLBAR_METRICS,
  type ToolbarSlot,
  toolbarWidth,
} from "./toolbar-fit";

// The schema sheet's bar, as the toolbar builds it (tools 36 px wide, the
// shape buttons 32, «100%» 48, «PNG» 68).
const SLOTS: ToolbarSlot[] = [
  { id: "select", group: "tools", priority: Number.POSITIVE_INFINITY },
  { id: "frame", group: "tools", priority: 63 },
  { id: "rect", group: "tools", priority: 66 },
  { id: "ellipse", group: "tools", priority: 62 },
  { id: "triangle", group: "tools", priority: 61 },
  { id: "line", group: "tools", priority: 65 },
  { id: "sticker", group: "tools", priority: 60 },
  { id: "library", group: "shapes", priority: 50 },
  { id: "last", group: "shapes", priority: 40 },
  { id: "undo", group: "history", unit: "history", priority: 20 },
  { id: "redo", group: "history", unit: "history", priority: 20 },
  { id: "zoom-out", group: "zoom", unit: "zoom", priority: 10 },
  { id: "zoom", group: "zoom", unit: "zoom", priority: 10 },
  { id: "zoom-in", group: "zoom", unit: "zoom", priority: 10 },
  { id: "png", group: "export", priority: 30 },
];
const WIDTHS: Record<string, number> = { library: 32, last: 32, zoom: 48, png: 68 };
const TOOLS = new Set(["select", "frame", "rect", "ellipse", "triangle", "line", "sticker"]);
const width = (id: string) => WIDTHS[id] ?? (TOOLS.has(id) ? 36 : 32);

describe("toolbarWidth", () => {
  it("adds controls, gaps, separators and the bar's padding", () => {
    // 7 tools, 2 shapes, 2 history, 3 zoom, 1 PNG; 4 separators.
    const controls = 7 * 36 + 2 * 32 + 2 * 32 + 32 + 48 + 32 + 68;
    expect(toolbarWidth(SLOTS, width, new Set())).toBe(10 + controls + 4 * 9 + (15 + 4 - 1) * 2);
  });

  it("counts «⋯» and its separator once something is in the menu", () => {
    const all = toolbarWidth(SLOTS, width, new Set());
    const hidden = new Set(["zoom-out", "zoom", "zoom-in"]);
    // −3 controls and their separator, + «⋯» and its separator.
    expect(toolbarWidth(SLOTS, width, hidden)).toBe(all - (32 + 48 + 32) - 3 * 2 + 32 + 2);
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

  it("then undo and redo, then «PNG», then the shapes", () => {
    const at = (available: number) => fitToolbar(SLOTS, width, available);
    // A 768 px window: the canvas is 519 px, less the gutters.
    expect([...at(503)].sort()).toEqual(["redo", "undo", "zoom", "zoom-in", "zoom-out"]);
    expect(at(400).has("png")).toBe(true);
    expect(at(400).has("library")).toBe(false);
    const narrow = at(300);
    expect(narrow.has("last")).toBe(true);
    expect(narrow.has("library")).toBe(true);
    expect(narrow.has("rect")).toBe(false);
  });

  it("then the rarer tools, never the pointer", () => {
    const hidden = fitToolbar(SLOTS, width, 150);
    expect(hidden.has("sticker")).toBe(true);
    expect(hidden.has("triangle")).toBe(true);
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
