// Popovers opened from the properties panel (colour, form, icons) open to
// the left of the panel itself, beside the field that opened them, as the
// design draws them — not over the panel.

export interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

// The box to place such a popover beside: a line on the panel's left edge
// as tall as the field (`panel` absent: the field itself).
export function besidePanel(field: Rect, panel: Rect | null): Rect {
  if (!panel) return field;
  return { left: panel.left, right: panel.left, top: field.top, bottom: field.bottom };
}

// A positioning anchor (Base UI's virtual element) for the field `element`
// inside the panel (the closest `aside[aria-label="Свойства"]`): read when
// the popover places itself, so it follows scrolling and resizing.
export function panelAnchor(element: () => Element | null): {
  getBoundingClientRect(): DOMRect;
} {
  return {
    getBoundingClientRect() {
      const field = element();
      if (!field) return new DOMRect();
      const panel = field.closest('aside[aria-label="Свойства"]');
      const box = besidePanel(
        field.getBoundingClientRect(),
        panel ? panel.getBoundingClientRect() : null,
      );
      return new DOMRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
    },
  };
}
