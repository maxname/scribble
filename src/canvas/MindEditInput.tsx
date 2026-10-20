import { useEffect, useRef, useState } from "react";
import type { EditorState } from "./editor";
import { TEXT_RENDERING } from "./label-layout";
import { FONT_STACKS } from "./style";

// Room for the caret after the words (screen px).
const CARET = 2;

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

// Typing a mind map node's words in place: a clear field right where the
// canvas draws them, in their font and colour (the node's shape and its ring
// stay on the canvas), growing from where they stay put — their left edge,
// right edge or middle. Enter or a click elsewhere keeps the words, Esc drops
// the change, Tab keeps them and adds a child.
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
      className="absolute z-20 border-0 bg-transparent p-0 outline-none"
      style={{
        left,
        top: edit.top,
        width,
        height: edit.height,
        fontFamily: FONT_STACKS.sans,
        fontSize: edit.fontSize,
        fontWeight: edit.fontWeight,
        lineHeight: `${edit.height}px`,
        textRendering: TEXT_RENDERING,
        color: edit.color,
        textAlign: edit.align,
      }}
    />
  );
}
