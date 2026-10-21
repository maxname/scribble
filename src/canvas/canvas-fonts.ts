// The web fonts the canvas draws with. Canvas text neither waits for nor
// triggers font loading, so the editor loads these faces itself and redraws
// once they are ready (editor.ts `loadCanvasFonts`).
import { FONT_STACKS } from "./style";

// Text a face is loaded for: one Latin and one Cyrillic letter. Fontsource
// splits each face into subsets by unicode-range, and `FontFaceSet.load(font)`
// without a sample loads only the one holding a space — the Latin subset —, so
// Russian labels and chips would be drawn in a fallback serif until some DOM
// text happened to pull the Cyrillic subset in.
export const FONT_SAMPLE = "Aа";

// Font faces a label may use (every family in regular and semibold, upright
// and italic).
export const LABEL_FONTS = (["sans", "mono", "serif"] as const).flatMap((family) =>
  ["400", "600"].flatMap((weight) =>
    ["normal", "italic"].map((style) => `${style} ${weight} 16px ${FONT_STACKS[family]}`),
  ),
);

// The canvas' own chrome: size and type chips, frame names, cursors' name
// chips, tags (mono 500, sans 500/700).
export const CHROME_FONTS = [
  `500 10px ${FONT_STACKS.mono}`,
  `500 12px ${FONT_STACKS.sans}`,
  `700 12px ${FONT_STACKS.sans}`,
];

export const CANVAS_FONTS = [...LABEL_FONTS, ...CHROME_FONTS];

// Loads every canvas font with both scripts; settles when all have loaded or
// failed (a missing face only means the fallback stays).
export function loadCanvasFonts(
  fonts: Pick<FontFaceSet, "load">,
  list: readonly string[] = CANVAS_FONTS,
): Promise<unknown> {
  return Promise.allSettled(list.map((font) => fonts.load(font, FONT_SAMPLE)));
}
