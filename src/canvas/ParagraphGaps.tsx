import { useEffect, useRef, useState } from "react";
import type { CanvasEditor } from "./editor";
import { paragraphAfter, paragraphElements, setParagraphAfter } from "./rich-dom";
import { MAX_PARAGRAPH_AFTER } from "./rich-text";

interface Gap {
  index: number;
  // In the canvas container (screen px).
  left: number;
  top: number;
  width: number;
  height: number;
  // Its space after (world px): own or the label's.
  value: number;
}

const HIT = 8; // screen px: the smallest gap still easy to grab

// The space after each paragraph of the block being edited, on the canvas:
// tinted, the caret's one stronger with its value on a chip, and draggable
// (1 px steps, Shift: 4 px; double-click: 0).
export function ParagraphGaps({
  editor,
  element,
  current,
  onChange,
}: {
  editor: CanvasEditor;
  element: HTMLDivElement;
  // The caret's paragraph.
  current: number | null;
  // After a gap changed (the panel's field follows).
  onChange(): void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [gaps, setGaps] = useState<Gap[]>([]);
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);

  // Measured from the editable whenever the canvas is drawn (zoom, pan, the
  // block grew) and as it is typed in.
  useEffect(() => {
    let last = "";
    const measure = () => {
      const container = rootRef.current?.parentElement;
      if (container) {
        const origin = container.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        const base = editor.editingStyle().paragraphSpacing;
        const items = paragraphElements(element);
        const next: Gap[] = items.slice(0, -1).map((el, index) => {
          const bottom = el.getBoundingClientRect().bottom;
          const top = (items[index + 1] as HTMLElement).getBoundingClientRect().top;
          return {
            index,
            left: box.left - origin.left,
            top: bottom - origin.top,
            width: box.width,
            height: Math.max(0, top - bottom),
            value: paragraphAfter(el) ?? base,
          };
        });
        const key = JSON.stringify(next);
        if (key !== last) {
          last = key;
          setGaps(next);
        }
      }
    };
    measure();
    element.addEventListener("input", measure);
    const stop = editor.onFrame(measure);
    return () => {
      stop();
      element.removeEventListener("input", measure);
    };
  }, [editor, element]);

  const set = (index: number, value: number) => {
    const el = paragraphElements(element)[index];
    if (!el) return;
    setParagraphAfter(el, value);
    editor.commitRichEdit();
    onChange();
  };

  return (
    <div
      ref={rootRef}
      data-text-toolbar
      className="document-surface pointer-events-none absolute inset-0 z-[5]"
    >
      {gaps.map((gap) => {
        const strong = gap.index === current || gap.index === hover || gap.index === drag;
        const grip = gap.index === hover || gap.index === drag;
        const hit = Math.max(HIT, gap.height);
        return (
          <div
            key={gap.index}
            className="absolute"
            style={{ left: gap.left, top: gap.top, width: gap.width, height: gap.height }}
          >
            <div
              className={strong ? "absolute inset-0 bg-ring/22" : "absolute inset-0 bg-ring/8"}
            />
            {grip && (
              <>
                <div className="absolute inset-x-0 top-0 h-px bg-ring" />
                <div className="absolute inset-x-0 bottom-0 h-px bg-ring" />
                <div className="absolute top-1/2 left-1/2 -mt-0.5 -ml-3 h-1 w-6 rounded-[2px] bg-ring ring-[1.5px] ring-white" />
              </>
            )}
            {strong && (
              <span className="absolute top-1/2 right-full mr-2 flex h-4 -translate-y-1/2 items-center whitespace-nowrap rounded-[4px] bg-ring px-1.25 font-medium font-mono text-[10px] text-white">
                {gap.value} px
              </span>
            )}
            {/* The handle: at least HIT px tall, centred on the gap. */}
            <div
              role="slider"
              aria-label={`Отступ после абзаца ${gap.index + 1}`}
              aria-valuenow={gap.value}
              aria-valuemin={0}
              aria-valuemax={MAX_PARAGRAPH_AFTER}
              tabIndex={-1}
              className="pointer-events-auto absolute inset-x-0 cursor-ns-resize"
              style={{ top: (gap.height - hit) / 2, height: hit }}
              onPointerEnter={() => setHover(gap.index)}
              onPointerLeave={() => setHover((h) => (h === gap.index ? null : h))}
              onMouseDown={(event) => event.preventDefault()}
              onPointerDown={(event) => {
                event.preventDefault();
                try {
                  event.currentTarget.setPointerCapture(event.pointerId);
                } catch {
                  // Not a live pointer (nothing to capture).
                }
                const startY = event.clientY;
                const start = gap.value;
                const target = event.currentTarget;
                setDrag(gap.index);
                const move = (e: PointerEvent) => {
                  const raw = start + (e.clientY - startY) / editor.zoom;
                  const step = e.shiftKey ? 4 : 1;
                  const next = Math.max(
                    0,
                    Math.min(MAX_PARAGRAPH_AFTER, Math.round(raw / step) * step),
                  );
                  set(gap.index, next);
                };
                const up = (e: PointerEvent) => {
                  if (target.hasPointerCapture(e.pointerId))
                    target.releasePointerCapture(e.pointerId);
                  target.removeEventListener("pointermove", move);
                  target.removeEventListener("pointerup", up);
                  setDrag(null);
                };
                target.addEventListener("pointermove", move);
                target.addEventListener("pointerup", up);
              }}
              onDoubleClick={() => set(gap.index, 0)}
            />
          </div>
        );
      })}
    </div>
  );
}
