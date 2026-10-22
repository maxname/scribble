// Text elements (node type "text", the toolbar's «Текст» · T): plain words on
// the canvas — no fill, border, shadow, icons, ports or «+»; lines do not
// attach to them and route straight through them. Their words are a block's
// formatted text (`rich`), always drawn rich, top-left in their box with no
// padding. Their height always follows the words; their width does too while
// `autoWidth` is on (put by a click), else it is the box's (drawn by a drag,
// or once a side or a corner was pulled) and the words wrap in it.
import type { Box, ShapeNode } from "./geometry";
import type { NodeStyle } from "./style";

// A new text's look: 14 px sans in ink, from the top-left.
export const TEXT_DEFAULTS: Partial<NodeStyle> = {
  fontFamily: "sans",
  fontSize: 14,
  bold: false,
  italic: false,
  underline: false,
  textColor: "ink",
  textAlign: "left",
  verticalAlign: "top",
  lineHeight: 1.25,
  paragraphSpacing: 0,
};

// What a text always is, whatever is stored: nothing round its words.
export const TEXT_LOOK: Partial<NodeStyle> = {
  fillStyle: "none",
  strokeStyle: "none",
  shadow: false,
  verticalAlign: "top",
};

// Words measured as laid out (world px).
export interface TextMeasure {
  width: number;
  height: number;
}

// The box a text takes for its words: `measure(width)` lays them out wrapped
// at `width` (null: never wrapped). An auto-width text is as wide as its
// longest line; a fixed one keeps its width. Both are as tall as the words —
// at least one line, so an empty text being typed in is not zero-sized.
export function textSize(
  node: Pick<ShapeNode, "width" | "autoWidth">,
  style: Pick<NodeStyle, "fontSize" | "lineHeight">,
  measure: (width: number | null) => TextMeasure,
): { width: number; height: number } {
  const line = style.fontSize * style.lineHeight;
  const min = Math.ceil(style.fontSize);
  if (node.autoWidth) {
    const laid = measure(null);
    return {
      width: Math.max(min, Math.ceil(laid.width)),
      height: Math.max(Math.ceil(line), Math.ceil(laid.height)),
    };
  }
  const width = Math.max(min, node.width);
  return { width, height: Math.max(Math.ceil(line), Math.ceil(measure(width).height)) };
}

// A size differs enough to be written again.
export function sizeChanged(box: Pick<Box, "width" | "height">, size: TextMeasure): boolean {
  return Math.abs(box.width - size.width) >= 1 || Math.abs(box.height - size.height) >= 1;
}

// A text's first words (its outline row, its name elsewhere): the first
// non-empty line, cut at `max` characters with an ellipsis.
export function textTitle(text: string, max = 40): string {
  const line =
    text
      .split("\n")
      .map((part) => part.trim())
      .find(Boolean) ?? "";
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}
