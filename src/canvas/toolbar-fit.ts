// Which of the canvas toolbar's controls fit in the canvas (pure; the
// toolbar measures them and its room). What does not fit goes to its «⋯»
// menu, a whole unit at a time, the lowest priority first: zoom, then undo
// and redo, then «Экспорт», then the rarer tools, «+ Вставить» among the
// last. The pointer tool and the active tool always stay; every tool keeps
// its key. The menu may be there anyway (`menu`: it holds more than what
// did not fit).

export interface ToolbarSlot {
  id: string;
  // Separators go between groups (and before «⋯»).
  group: string;
  // Slots of one unit go to the menu together (default: the slot alone).
  unit?: string;
  // Lower goes first; Infinity never goes.
  priority: number;
}

export interface ToolbarMetrics {
  // The bar's padding and border, both sides together.
  padding: number;
  // Between controls.
  gap: number;
  // A separator with its margins.
  separator: number;
  // The «⋯» button.
  overflow: number;
}

// The bar's classes: `p-1` and a 1px border, `gap-0.5`, separators `mx-1`.
export const TOOLBAR_METRICS: ToolbarMetrics = { padding: 10, gap: 2, separator: 9, overflow: 32 };

// A control's width before it was ever on screen (px): every icon control
// is 32 (tools too), «100%» 60 (48 for its words, 6 a side); one with its
// words (a diagram's tools: 7 px in, a 16 px icon, 6 px, the words at
// 12.5 px, 9 px out) about 7 px a letter more.
export function guessWidth(id: string, label?: string): number {
  if (id === "zoom") return 60;
  return label ? Math.round(7 + 16 + 6 + label.length * 7 + 9) : 32;
}

// The space kept between the bar and the canvas' sides.
export const TOOLBAR_GUTTER = 8;

// The bar's width with `hidden` slots in the menu (and «⋯» shown anyway
// with `menu`).
export function toolbarWidth(
  slots: readonly ToolbarSlot[],
  width: (id: string) => number,
  hidden: ReadonlySet<string>,
  metrics: ToolbarMetrics = TOOLBAR_METRICS,
  menu = false,
): number {
  const shown = slots.filter((slot) => !hidden.has(slot.id));
  const groups = new Set(shown.map((slot) => slot.group)).size;
  // «⋯» is one more control after one more separator.
  const more = menu || shown.length < slots.length ? 1 : 0;
  const controls = shown.length + more;
  const separators = Math.max(0, groups - 1) + (groups > 0 ? more : 0);
  if (controls === 0) return metrics.padding;
  return (
    metrics.padding +
    shown.reduce((sum, slot) => sum + width(slot.id), 0) +
    more * metrics.overflow +
    separators * metrics.separator +
    (controls + separators - 1) * metrics.gap
  );
}

// The slots that go to the menu so the bar fits in `available` px: whole
// units, lowest priority first (among equals, the later one first), until it
// fits or only the ones that never go are left.
export function fitToolbar(
  slots: readonly ToolbarSlot[],
  width: (id: string) => number,
  available: number,
  metrics: ToolbarMetrics = TOOLBAR_METRICS,
  menu = false,
): Set<string> {
  const hidden = new Set<string>();
  const units = new Map<string, { priority: number; last: number; ids: string[] }>();
  slots.forEach((slot, index) => {
    const key = slot.unit ?? slot.id;
    const unit = units.get(key);
    if (unit) {
      unit.priority = Math.max(unit.priority, slot.priority);
      unit.last = index;
      unit.ids.push(slot.id);
    } else {
      units.set(key, { priority: slot.priority, last: index, ids: [slot.id] });
    }
  });
  const order = [...units.values()]
    .filter((unit) => Number.isFinite(unit.priority))
    .sort((a, b) => a.priority - b.priority || b.last - a.last);
  for (const unit of order) {
    if (toolbarWidth(slots, width, hidden, metrics, menu) <= available) break;
    for (const id of unit.ids) hidden.add(id);
  }
  return hidden;
}

// Whether the bar, centred, reaches into the canvas' bottom-right corner
// where the agent's bubble sits (then the bubble moves up above it).
export function reachesCorner(canvas: number, bar: number, corner: number): boolean {
  return canvas / 2 + bar / 2 > canvas - corner;
}
