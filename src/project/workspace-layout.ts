// How the project workspace shares the window between the pages sidebar, the
// canvas and the properties panel (pure; ProjectTab applies it).
//
// The rule:
// - The canvas keeps at least CANVAS_MIN px (its toolbar then fits with the
//   tools, the shapes and «PNG»; the rest goes to its «⋯» menu).
// - The user's choices are remembered (outline-store: `sidebar.hidden` and the
//   «properties» section) and respected where they fit: a wanted panel that
//   does not fit folds by itself, its choice untouched, and comes back when
//   the window is wide enough again.
// - The properties panel goes first (editing needs it): it fits in a window
//   of MIN_WINDOW px and more (248 px beside the minimal canvas). The sidebar
//   fits when, at its narrowest, it leaves the canvas its minimum beside the
//   properties panel (when that is wanted); it is shown at the width the user
//   gave it, narrowed while the canvas needs the room (not remembered).
// - A folded panel's toggle in the project bar still opens it: it stays open
//   (`forced`, not remembered) until hidden again or until the window gets to
//   where it fits (or no longer does). Hiding a forced panel folds it back
//   without changing the choice; showing or hiding a panel that fits changes
//   the remembered choice.
// - The properties panel docks beside the canvas when the canvas keeps its
//   minimum; otherwise (the sidebar opened by hand in a narrow window, or a
//   window under MIN_WINDOW) it floats over the canvas' right edge.

// The canvas' narrowest width (px).
export const CANVAS_MIN = 512;
// The properties panel (StylePanel's `w-62`).
export const PROPERTIES_WIDTH = 248;
// The narrowest window the editor is laid out for; under it a notice says so
// and the properties panel folds.
export const MIN_WINDOW = 768;
// The 1px handle between the sidebar and the canvas (there when folded too).
export const HANDLE_WIDTH = 1;
// The pages sidebar's width (px), remembered in outline-store.
export const SIDEBAR_WIDTH = { default: 240, min: 180, max: 420 };

// A panel's state: the user's remembered choice, and opened by hand where it
// does not fit.
export interface PanelChoice {
  wanted: boolean;
  forced: boolean;
}

export interface WorkspaceInput {
  // The workspace (window) width.
  width: number;
  // `width`: the remembered sidebar width.
  sidebar: PanelChoice & { width: number };
  // `available`: there is a properties panel (editors).
  properties: PanelChoice & { available: boolean };
}

export interface WorkspaceLayout {
  // `width`: the sidebar's width when shown.
  sidebar: { shown: boolean; fits: boolean; width: number };
  properties: { shown: boolean; fits: boolean; mode: "docked" | "overlay" };
  // The canvas' width, and the least it may be given (the canvas panel's
  // minimum size while the sidebar is dragged).
  canvas: number;
  canvasMin: number;
  // Under MIN_WINDOW: the editor says it is meant for wider windows.
  narrow: boolean;
}

export function workspaceLayout({ width, sidebar, properties }: WorkspaceInput): WorkspaceLayout {
  const propsWanted = properties.available && properties.wanted;
  const sidebarFits =
    width - SIDEBAR_WIDTH.min - HANDLE_WIDTH - (propsWanted ? PROPERTIES_WIDTH : 0) >= CANVAS_MIN;
  const sidebarShown = sidebar.wanted && (sidebarFits || sidebar.forced);
  const propsFits = width >= MIN_WINDOW;
  const propsShown = propsWanted && (propsFits || properties.forced);
  const docked =
    width - (sidebarShown ? SIDEBAR_WIDTH.min : 0) - HANDLE_WIDTH - PROPERTIES_WIDTH >= CANVAS_MIN;
  // What the sidebar and the canvas share.
  const group = width - (propsShown && docked ? PROPERTIES_WIDTH : 0);
  const sidebarWidth = clamp(
    sidebar.width,
    SIDEBAR_WIDTH.min,
    Math.max(SIDEBAR_WIDTH.min, Math.min(SIDEBAR_WIDTH.max, group - HANDLE_WIDTH - CANVAS_MIN)),
  );
  const canvas = Math.max(0, group - HANDLE_WIDTH - (sidebarShown ? sidebarWidth : 0));
  return {
    sidebar: { shown: sidebarShown, fits: sidebarFits, width: sidebarWidth },
    properties: { shown: propsShown, fits: propsFits, mode: docked ? "docked" : "overlay" },
    canvas,
    canvasMin: Math.max(0, Math.min(CANVAS_MIN, group - HANDLE_WIDTH - SIDEBAR_WIDTH.min)),
    narrow: width < MIN_WINDOW,
  };
}

// A panel's show/hide toggle: the next state. Hiding a panel opened by hand
// where it does not fit keeps the remembered choice.
export function togglePanel(choice: PanelChoice, shown: boolean, fits: boolean): PanelChoice {
  if (shown) {
    return fits ? { wanted: false, forced: false } : { wanted: choice.wanted, forced: false };
  }
  return { wanted: true, forced: !fits };
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
