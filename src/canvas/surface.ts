// The page canvas is the diagram's paper. Diagrams keep their print colours in
// both themes (never inverted: they are printed and exported as they are), so
// the canvas stays a light surface in the dark theme too — a slightly dimmed
// desk inside the dark chrome, on which white frames read as sheets — and what
// the editor draws on it (the dot grid, frame names, the selection ring and
// its chips, guides, drop targets) takes the variants that read on paper. The
// chrome over the canvas (toolbar, status pill, panels, popovers) follows the
// theme. Mirrored by the `--document*` tokens in index.css (bg-document, the
// `.document-surface` scope for DOM pieces drawn on the canvas).

export interface DocumentSurface {
  // The canvas tone (CSS behind the transparent Pixi canvas) and the patch
  // under a line's label off frames.
  canvas: number;
  // The dot grid (a CSS colour).
  dot: string;
  // Names above top-level frames.
  frameLabel: number;
  // Selection outlines, handles, size chips, guides, the frame being dropped
  // into.
  ring: number;
}

// The light theme: half a tone off the chrome's background (#fdf8f5 mixed with
// 4.5% of the ink, like the `bg-canvas` token).
const LIGHT: DocumentSurface = {
  canvas: 0xf3eeeb,
  dot: "rgb(40 33 29 / 0.13)",
  frameLabel: 0x706762,
  ring: 0x6d28d9,
};

// The dark theme: the same paper dimmed 6% towards the chrome (#140f0c), so it
// glares less and white frames stand out a little more. Default ink reads at
// 12.2:1 on it (13.8:1 on the light one); frame names a step darker to keep
// 4.5:1 at 12px.
const DARK: DocumentSurface = {
  canvas: 0xe6e1de,
  dot: "rgb(40 33 29 / 0.13)",
  frameLabel: 0x655c57,
  ring: 0x6d28d9,
};

export function documentSurface(dark: boolean): DocumentSurface {
  return dark ? DARK : LIGHT;
}
