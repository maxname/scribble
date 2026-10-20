// The smart block's list (smart-block.ts): while the name of a block just
// made is typed, the catalog blocks it may stand for, under the block — the
// highlighted one is applied by Tab (form, style, name, icon) —, and «просто
// текст». The editor handles the keys; a click chooses too. It follows the
// block on the canvas.
import { cn } from "cn";
import { useLayoutEffect, useRef } from "react";
// Type-only: the editor (and Pixi.js) load lazily in their own chunk.
import type { CanvasEditor } from "./editor";
import { ItemBadge, KeyCap, Marked } from "./palette-ui";
import { smartProjectOptions, smartSubtitle } from "./smart-block";

// Below the block (and below its label when that is under the drawing).
const GAP = 6;

export function SmartBlockList({
  editor,
  projectId,
  text,
  active,
}: {
  editor: CanvasEditor;
  projectId: string;
  text: string;
  active: number;
}) {
  const options = smartProjectOptions(text, editor.projectComponents());
  const list = useRef<HTMLDivElement>(null);

  // Follows the block on screen without re-rendering (placed whenever the
  // canvas is drawn), kept inside the canvas.
  useLayoutEffect(() => {
    const place = () => {
      const element = list.current;
      const box = editor.editingScreenBox();
      const field = editor.richEditingElement();
      const host = element?.offsetParent;
      if (!element || !box || !(host instanceof HTMLElement)) return;
      let bottom = box.y + box.height;
      if (field) {
        const rect = field.getBoundingClientRect();
        bottom = Math.max(bottom, rect.bottom - host.getBoundingClientRect().top);
      }
      const left = Math.max(8, Math.min(box.x, host.clientWidth - element.offsetWidth - 8));
      element.style.transform = `translate(${Math.round(left)}px, ${Math.round(bottom + GAP)}px)`;
    };
    place();
    return editor.onFrame(place);
  }, [editor]);

  if (options.length === 0) return null;
  const choose = (index: number) => editor.chooseSmart(index);
  const plain = options.length;
  return (
    <div
      ref={list}
      role="listbox"
      aria-label="Тип блока по имени"
      className="absolute top-0 left-0 z-20 flex w-75 flex-col rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-float"
    >
      <span className="px-1.5 pt-0.5 pb-1 font-semibold text-[11px] text-muted-foreground">
        Тип блока по имени
      </span>
      {options.map((option, i) => (
        <button
          key={option.kind === "component" ? `component:${option.component.id}` : option.block.id}
          type="button"
          role="option"
          aria-selected={i === active}
          // Keeps the caret in the block's text.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => choose(i)}
          className={cn(
            "flex h-10 items-center gap-2.5 rounded-[7px] px-1.5 text-left outline-none",
            i === active && "bg-accent",
          )}
        >
          <ItemBadge
            item={
              option.kind === "component"
                ? { kind: "component", component: option.component }
                : { kind: "block", block: option.block }
            }
            projectId={projectId}
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium text-[13px] leading-tight">
              <Marked
                text={option.kind === "component" ? option.component.name : option.block.name}
                marks={option.marks}
              />
            </span>
            <span className="truncate text-[11.5px] text-muted-foreground leading-tight">
              {option.kind === "component"
                ? "компонент проекта · вставить ссылкой"
                : smartSubtitle(option.block)}
            </span>
          </span>
          {i === active && <KeyCap>{option.kind === "component" ? "Enter" : "Tab"}</KeyCap>}
        </button>
      ))}
      <button
        type="button"
        role="option"
        aria-selected={active === plain}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => choose(plain)}
        className={cn(
          "flex h-10 flex-col justify-center rounded-[7px] px-2 text-left outline-none",
          active === plain && "bg-accent",
        )}
      >
        <span className="truncate font-medium text-[13px] leading-tight">
          «{text.trim()}» — просто текст
        </span>
        <span className="truncate text-[11.5px] text-muted-foreground leading-tight">
          обычный блок без типа
        </span>
      </button>
    </div>
  );
}
