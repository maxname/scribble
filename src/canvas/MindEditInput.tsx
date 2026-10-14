import { useEffect, useRef, useState } from "react";
import type { EditorState } from "./editor";

// Typing a mind map node's words in place: an input over the node, sized
// and styled like it. Enter or a click elsewhere keeps the words, Esc drops
// the change, Tab keeps them and adds a child.
export function MindEditInput({
  edit,
  onDone,
}: {
  edit: NonNullable<EditorState["mindEdit"]>;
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
  return (
    <input
      ref={ref}
      aria-label="Текст узла"
      value={text}
      onChange={(event) => setText(event.target.value)}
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
      className="absolute z-20 rounded-md border-2 border-ring bg-card px-1.5 outline-none"
      style={{
        left: edit.box.x - 2,
        top: edit.box.y - 2,
        width: edit.box.width + 4,
        height: edit.box.height + 4,
        fontSize: edit.fontSize,
        fontWeight: edit.bold ? 600 : 500,
        textAlign: edit.center ? "center" : "left",
      }}
    />
  );
}
