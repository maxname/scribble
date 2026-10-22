import { useEffect, useRef, useState } from "react";
import type { EditorState } from "./editor";
import { TEXT_RENDERING } from "./label-layout";
import { FONT_STACKS } from "./style";

// Room for the caret after the words (screen px).
const CARET = 2;
// The field round the words (screen px): its inner padding and its border.
const PAD_X = 6;
const PAD_Y = 2;
const BORDER = 1.5;
// The words on the white field (print ink, the centre's white words too).
const PAPER_INK = "#28211d";

let measuring: CanvasRenderingContext2D | null = null;

// The words' width in a CSS font, measured as the canvas measures them.
function wordsWidth(text: string, font: string): number {
  if (!measuring) {
    measuring = document.createElement("canvas").getContext("2d");
    if (!measuring) return 0;
    measuring.textRendering = TEXT_RENDERING;
  }
  measuring.font = font;
  return measuring.measureText(text).width;
}

// Typing a mind map node's words in place (the design's 2.8): a white field
// with the selection ring — a pill on a pill or the centre — round the words,
// which stay right where the canvas draws them, in their font, growing from
// where they stay put — their left edge, right edge or middle. Enter or a
// click elsewhere keeps the words, Esc drops the change, Tab keeps them and
// adds a child.
export function MindEditInput({
  edit,
  onType,
  onDone,
}: {
  edit: NonNullable<EditorState["mindEdit"]>;
  // The words as they are typed.
  onType?(text: string): void;
  onDone(text: string | null, then?: "child" | "sibling"): void;
}) {
  const [text, setText] = useState(edit.text);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
  }, []);
  const finish = (value: string | null, then?: "child" | "sibling") => {
    if (done.current) return;
    done.current = true;
    onDone(value, then);
  };
  const width =
    Math.ceil(wordsWidth(text, `${edit.fontWeight} ${edit.fontSize}px ${FONT_STACKS.sans}`)) +
    CARET;
  const left =
    edit.align === "left"
      ? edit.anchor
      : edit.align === "right"
        ? edit.anchor - width
        : edit.anchor - width / 2;
  // The field's padding and border lie round the words, not over them.
  const frameX = PAD_X + BORDER;
  const frameY = PAD_Y + BORDER;
  return (
    <input
      ref={ref}
      aria-label="Текст узла"
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        onType?.(event.target.value);
      }}
      onBlur={() => finish(text)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          finish(text);
        } else if (event.key === "Escape") {
          event.preventDefault();
          finish(null);
        } else if (event.key === "Tab") {
          event.preventDefault();
          finish(text, "child");
        }
      }}
      className="absolute z-20 box-border outline-none"
      style={{
        left: left - frameX,
        top: edit.top - frameY,
        width: width + frameX * 2,
        height: edit.height + frameY * 2,
        padding: `${PAD_Y}px ${PAD_X}px`,
        // Print paper and the canvas' selection violet: the field lies on
        // the sheet, alike in both themes.
        // A pill is drawn white and ringed by the canvas: the field is bare.
        background: edit.bare ? "transparent" : "#ffffff",
        border: `${BORDER}px solid ${edit.bare ? "transparent" : "var(--document-ring)"}`,
        borderRadius: edit.align === "center" ? 999 : 6,
        boxShadow: edit.bare
          ? "none"
          : "0 0 0 3px color-mix(in srgb, var(--document-ring) 18%, transparent)",
        fontFamily: FONT_STACKS.sans,
        fontSize: edit.fontSize,
        fontWeight: edit.fontWeight,
        lineHeight: `${edit.height}px`,
        textRendering: TEXT_RENDERING,
        color: PAPER_INK,
        textAlign: edit.align,
      }}
    />
  );
}
