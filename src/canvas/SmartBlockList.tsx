// The smart block's list (smart-block.ts): while the name of a block just
// made is typed, the project's components with that name — Enter makes the
// block an instance — and the catalog blocks it may stand for, under the
// block — the highlighted one is applied by Tab (form, style, name, icon) —,
// and «просто текст». The editor handles the keys; a click chooses too. It follows the
// block on the canvas.
// Rows as the design's 3.2 draws them: technologies on a letter tile («PG»
// in white on the catalog's tone — `smartTile`), their key («↵» for a
// component, «Tab» for a catalog block) on every row.
import { IconServer } from "@tabler/icons-react";
import { cn } from "cn";
import { useLayoutEffect, useRef } from "react";
import { Icon } from "@/components/icon";
// Type-only: the editor (and Pixi.js) load lazily in their own chunk.
import type { CanvasEditor } from "./editor";
import { TINTS } from "./palette";
import { ItemBadge, Marked, tintStyle } from "./palette-ui";
import { smartSubtitle, smartTile } from "./smart-block";
import { paletteComponent } from "./use-components";

// Below the block (and below its label when that is under the drawing):
// 10px clear of the selection ring round it.
const GAP = 14;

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
  const options = editor.smartChoicesFor(text);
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
      let top = box.y;
      let bottom = box.y + box.height;
      if (field) {
        const rect = field.getBoundingClientRect();
        const origin = host.getBoundingClientRect().top;
        top = Math.min(top, rect.top - origin);
        bottom = Math.max(bottom, rect.bottom - origin);
      }
      const toolbar = host.querySelector<HTMLElement>("[data-text-toolbar]");
      if (toolbar) {
        top = Math.min(top, toolbar.getBoundingClientRect().top - host.getBoundingClientRect().top);
      }
      element.style.maxWidth = `${Math.max(0, host.clientWidth - 16)}px`;
      const below = host.clientHeight - bottom - GAP - 8;
      const above = top - GAP - 8;
      const fitsBelow = element.scrollHeight <= below;
      const placeBelow = fitsBelow || below >= above;
      element.style.maxHeight = `${Math.max(40, placeBelow ? below : above)}px`;
      const left = Math.max(8, Math.min(box.x, host.clientWidth - element.offsetWidth - 8));
      const y = placeBelow ? bottom + GAP : top - GAP - element.offsetHeight;
      element.style.transform = `translate(${Math.round(left)}px, ${Math.round(Math.max(8, Math.min(y, host.clientHeight - element.offsetHeight - 8)))}px)`;
    };
    place();
    const element = list.current;
    const selected = element?.querySelectorAll<HTMLElement>('[role="option"]')[active];
    if (element && selected) {
      const top = selected.offsetTop;
      const bottom = top + selected.offsetHeight;
      if (top < element.scrollTop) element.scrollTop = top;
      else if (bottom > element.scrollTop + element.clientHeight) {
        element.scrollTop = bottom - element.clientHeight;
      }
    }
    return editor.onFrame(place);
  });

  if (options.length === 0) return null;
  const choose = (index: number) => editor.chooseSmart(index);
  const plain = options.length;
  return (
    <div
      ref={list}
      role="listbox"
      aria-label="Тип блока по имени"
      className="absolute top-0 left-0 z-20 flex w-75 flex-col overflow-y-auto rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-float"
    >
      <span className="px-1.5 pt-0.5 pb-1 font-semibold text-[11px] text-muted-foreground">
        Тип блока по имени
      </span>
      {options.map((option, i) => {
        const component = option.kind === "component" ? option.component : null;
        const name = component ? component.name : option.kind === "block" ? option.block.name : "";
        const tile = option.kind === "block" ? smartTile(option.block) : null;
        return (
          <button
            key={
              component
                ? `component:${component.id}`
                : option.kind === "block"
                  ? option.block.id
                  : i
            }
            type="button"
            role="option"
            aria-selected={i === active}
            title={name}
            // Keeps the caret in the block's text.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(i)}
            className={cn(
              "flex h-10 flex-none items-center gap-2.5 rounded-lg px-2 text-left outline-none",
              i === active && "bg-accent",
            )}
          >
            {tile ? (
              <span
                aria-hidden
                data-tile={tile.letters}
                className="flex size-7 flex-none items-center justify-center rounded-[7px] font-bold text-[9px] text-white"
                style={{ background: tile.color }}
              >
                {tile.letters}
              </span>
            ) : (
              <ItemBadge
                item={
                  component
                    ? { kind: "component", component: paletteComponent(component) }
                    : {
                        kind: "block",
                        block: (option as Extract<typeof option, { kind: "block" }>).block,
                      }
                }
                projectId={projectId}
              />
            )}
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium text-[13px] leading-tight">
                <Marked text={name} marks={option.marks} />
              </span>
              <span className="truncate text-[11px] text-muted-foreground leading-tight">
                {option.kind === "component"
                  ? "компонент проекта · ссылка"
                  : smartSubtitle(option.block)}
              </span>
            </span>
            <span className="ml-auto flex-none whitespace-nowrap text-[11px] text-muted-foreground">
              {component ? "↵" : "Tab"}
            </span>
          </button>
        );
      })}
      <button
        type="button"
        role="option"
        aria-selected={active === plain}
        title={`«${text.trim()}» — просто текст`}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => choose(plain)}
        className={cn(
          "flex h-10 flex-none items-center gap-2.5 rounded-lg px-2 text-left outline-none",
          active === plain && "bg-accent",
        )}
      >
        <span
          aria-hidden
          className="flex size-7 flex-none items-center justify-center rounded-[7px] [&_svg]:size-[15px]"
          style={tintStyle(TINTS.blue)}
        >
          <Icon icon={IconServer} stroke={1.9} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium text-[13px] leading-tight">
            «{text.trim()}» — просто текст
          </span>
          <span className="truncate text-[11px] text-muted-foreground leading-tight">
            обычный блок без типа
          </span>
        </span>
      </button>
    </div>
  );
}
