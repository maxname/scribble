// The page canvas is a desk the sheets (top-level frames) lie on. Sheets and
// everything on them keep their print colours in both themes (never inverted:
// they are printed and exported as they are). In the light theme the desk is
// light paper half a tone off white; in the dark one it is dark, like the
// chrome (decision R1), and what lies on it outside any sheet is drawn in
// dark-theme colours so it reads (desk.ts). What the editor draws on the desk
// (the dot grid, frame names, the selection ring and its chips, guides, drop
// targets, hints) takes the variants that read on it and on white sheets.
// The chrome over the canvas (toolbar, status pill, panels, popovers) follows
// the theme. Mirrored by the `--desk*` tokens in index.css (`.document-surface`
// for DOM pieces drawn on the canvas); `--document*` stay the light paper
// that print-coloured pictures (thumbnails, previews) sit on.

export interface DocumentSurface {
  // The desk tone (CSS behind the transparent Pixi canvas) and the patch
  // under a line's label off frames.
  canvas: number;
  // Whether the desk is dark: what lies on it outside sheets takes dark
  // colours (desk.ts), unfilled sheets get the light paper below.
  dark: boolean;
  // An unfilled sheet's paper on the desk (the light desk tone, so a sheet
  // looks the same in both themes) and the patch under labels on it.
  sheet: number;
  // The dot grid (a CSS colour).
  dot: string;
  // Names above top-level frames, sheet captions.
  frameLabel: number;
  // Selection outlines, handles, size chips, guides, the frame being dropped
  // into: reads on the desk and on white sheets, white words on it.
  ring: number;
  // Dark hint pills («Клик — такой же блок рядом…», «Добавить порт») with
  // light words: a step off the desk so they still show on a dark one.
  hint: number;
}

// The light theme: half a tone off the chrome's background (#fdf8f5 mixed with
// 4.5% of the ink, like the `bg-canvas` token).
const LIGHT: DocumentSurface = {
  canvas: 0xf3eeeb,
  dark: false,
  sheet: 0xf3eeeb,
  dot: "rgb(40 33 29 / 0.13)",
  frameLabel: 0x706762,
  ring: 0x6d28d9,
  hint: 0x28211d,
};

// The dark theme: a warm dark desk a step above the chrome's background
// (#140f0c), as in the mockups 5.6–5.10; light ink reads on it at 14:1,
// frame names (the chrome's muted words) at 6:1. The ring is the chrome's
// primary: 3:1 on the desk (graphics), 5.7:1 on white sheets, white words
// on its chips at 5.7:1.
const DARK: DocumentSurface = {
  canvas: 0x1c1713,
  dark: true,
  sheet: 0xf3eeeb,
  dot: "rgb(236 230 227 / 0.11)",
  frameLabel: 0xa59d98,
  ring: 0x7c3aed,
  hint: 0x3b3430,
};

export function documentSurface(dark: boolean): DocumentSurface {
  return dark ? DARK : LIGHT;
}

// The desk's tone in the dark theme (desk.ts maps colours against it).
export const DARK_DESK = DARK.canvas;
