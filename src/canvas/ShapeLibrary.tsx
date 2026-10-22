import { IconSearch } from "@tabler/icons-react";
import { cn } from "cn";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { SHAPE_DRAG_TYPE, ShapeGlyph, useRecentShapes } from "./ShapeGlyph";
import {
  SHAPE_CATEGORIES,
  type ShapeCategory,
  type ShapeId,
  type ShapeKind,
  type ShapeMatch,
  searchShapes,
  shapeInfo,
} from "./shapes";
import { shortcutKey } from "./shortcuts";

// The toolbar's shapes button: a cylinder and a square, a corner mark for
// the popover.
function ShapesSign() {
  return (
    <>
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M3 6c0-1.7 2.7-3 6-3s6 1.3 6 3-2.7 3-6 3-6-1.3-6-3zM3 6v6c0 1.7 2.7 3 6 3" />
        <rect x="13" y="13" width="8" height="8" rx="1.5" />
      </svg>
      <svg
        width="7"
        height="7"
        viewBox="0 0 8 8"
        className="absolute right-0.75 bottom-0.75"
        aria-hidden
      >
        <path d="M7 1v6H1z" fill="currentColor" opacity=".7" />
      </svg>
    </>
  );
}

const TABS: { id: ShapeCategory | "all"; name: string }[] = [
  { id: "all", name: "Все" },
  ...SHAPE_CATEGORIES.filter((c) => c.id !== "basic").map((c) => ({ id: c.id, name: c.short })),
];

// «Фигуры» (Shift+A): search, groups, recent shapes; a click picks the shape
// to draw on the canvas, dragging drops it there. With `anchor` (the
// toolbar's «⋯» while the button is in its menu) there is no button: the
// popover opens by that control.
export function ShapeLibraryButton({
  open,
  onOpenChange,
  active,
  disabled,
  onPick,
  anchor,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  // The shape tool is on (the button looks pressed).
  active: boolean;
  disabled?: boolean;
  onPick(id: ShapeId): void;
  anchor?: RefObject<Element | null>;
}) {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<ShapeCategory | "all">("all");
  const search = useRef<HTMLInputElement>(null);
  const recent = useRecentShapes((state) => state.ids);
  const addRecent = useRecentShapes((state) => state.add);
  useEffect(() => {
    if (!open) {
      setQuery("");
      setTab("all");
    }
  }, [open]);

  const pick = (id: ShapeId) => {
    addRecent(id);
    onPick(id);
    onOpenChange(false);
  };
  const matches = searchShapes(query);
  const shown = (category: ShapeCategory) =>
    matches.filter((m) => m.shape.category === category && (tab === "all" || tab === category));
  const sections = SHAPE_CATEGORIES.filter((c) => c.id !== "basic" || tab === "all");

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      {!anchor && (
        <Tooltip>
          <TooltipTrigger
            render={
              <PopoverTrigger
                render={
                  <button
                    type="button"
                    aria-label="Фигуры"
                    disabled={disabled}
                    className={cn(
                      "relative flex size-8 items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
                      open || active
                        ? "bg-primary/13 text-primary"
                        : "text-secondary-foreground hover:bg-muted",
                    )}
                  />
                }
              />
            }
          >
            <ShapesSign />
          </TooltipTrigger>
          <TooltipContent side="top">
            Фигуры <Kbd>⇧A</Kbd>
          </TooltipContent>
        </Tooltip>
      )}
      <PopoverContent
        anchor={anchor}
        side="top"
        sideOffset={10}
        className="w-98 gap-2 rounded-xl p-3 text-[13px]"
        initialFocus={search}
        onKeyDown={(event) => {
          if (shortcutKey(event) === "/" && document.activeElement !== search.current) {
            event.preventDefault();
            search.current?.focus();
          }
        }}
      >
        <label className="flex h-8 items-center gap-2 rounded-lg border border-input bg-background pr-2 pl-2.5 inset-shadow-field focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
          <Icon icon={IconSearch} className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            ref={search}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Поиск фигур"
            aria-label="Поиск фигур"
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
          />
          <KeyCap>/</KeyCap>
        </label>
        <div className="flex h-7.5 gap-0.5 rounded-lg bg-muted p-0.5 text-xs">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={tab === item.id}
              onClick={() => setTab(item.id)}
              className={cn(
                "flex items-center whitespace-nowrap rounded-md px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                tab === item.id
                  ? "bg-card font-medium shadow-control"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.name}
            </button>
          ))}
        </div>
        <div className="-mx-3 flex max-h-[min(60vh,420px)] flex-col gap-2 overflow-y-auto px-3">
          {!query && recent.length > 0 && (
            <>
              <SectionTitle>Недавние</SectionTitle>
              <div className="grid grid-cols-8 gap-1">
                {recent.slice(0, 8).map((id) => (
                  <Tooltip key={id}>
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          aria-label={shapeInfo(id).name}
                          draggable
                          onDragStart={(event) => event.dataTransfer.setData(SHAPE_DRAG_TYPE, id)}
                          onClick={() => pick(id)}
                          className="flex h-8.5 items-center justify-center rounded-md outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
                        />
                      }
                    >
                      <ShapeGlyph id={id} width={30} height={20} />
                    </TooltipTrigger>
                    <TooltipContent>{shapeInfo(id).name}</TooltipContent>
                  </Tooltip>
                ))}
              </div>
            </>
          )}
          {sections.map((category) => {
            const items = shown(category.id);
            if (items.length === 0) return null;
            return (
              <div key={category.id} className="flex flex-col gap-1.5">
                <SectionTitle aside={String(items.length)}>{category.name}</SectionTitle>
                <div className="grid grid-cols-4 gap-1">
                  {items.map((match) => (
                    <ShapeTile key={match.shape.id} match={match} onPick={pick} />
                  ))}
                </div>
              </div>
            );
          })}
          {matches.length === 0 && (
            <p className="py-4 text-center text-muted-foreground text-xs">Ничего не нашлось</p>
          )}
        </div>
        <p className="text-[11px] text-muted-foreground leading-[1.4]">
          Кликните и нарисуйте на холсте или перетащите. <KeyCap>⇧A</KeyCap> — открыть,{" "}
          <KeyCap>/</KeyCap> — поиск.
        </p>
      </PopoverContent>
    </Popover>
  );
}

function ShapeTile({ match, onPick }: { match: ShapeMatch; onPick(id: ShapeId): void }) {
  const { shape } = match;
  return (
    <button
      type="button"
      draggable
      onDragStart={(event) => event.dataTransfer.setData(SHAPE_DRAG_TYPE, shape.id)}
      onClick={() => onPick(shape.id)}
      className="flex h-17 flex-col items-center justify-center gap-1.5 rounded-lg px-1 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <ShapeGlyph id={shape.id} width={44} height={28} />
      <span className="w-full truncate text-center text-[11.5px] text-secondary-foreground">
        <Marked text={shape.name} marks={match.marks} />
      </span>
    </button>
  );
}

// The last shape drawn: a click draws it again.
export function LastShapeButton({
  kind,
  active,
  disabled,
  onClick,
}: {
  kind: ShapeKind;
  active: boolean;
  disabled?: boolean;
  onClick(): void;
}) {
  const name = shapeInfo(kind).name;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={`Последняя фигура: ${name}`}
            aria-pressed={active}
            disabled={disabled}
            onClick={onClick}
            className={cn(
              "flex size-8 items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
              active ? "bg-primary/13 text-primary" : "text-secondary-foreground hover:bg-muted",
            )}
          />
        }
      >
        <ShapeGlyph id={kind} width={22} height={14} mono />
      </TooltipTrigger>
      <TooltipContent side="top">Последняя: {name}</TooltipContent>
    </Tooltip>
  );
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: string }) {
  return (
    <div className="mt-0.5 flex items-center justify-between">
      <span className="font-semibold text-[11px] text-muted-foreground">{children}</span>
      {aside && <span className="text-[11px] text-muted-foreground tabular-nums">{aside}</span>}
    </div>
  );
}

export function KeyCap({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-[4px] border bg-muted px-1 font-medium font-mono text-[10.5px] text-muted-foreground">
      {children}
    </span>
  );
}

// A name with matched letters in bold.
export function Marked({ text, marks }: { text: string; marks: [number, number][] }) {
  if (marks.length === 0) return <>{text}</>;
  const pieces: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of marks) {
    if (start > at) pieces.push(text.slice(at, start));
    pieces.push(<b key={start}>{text.slice(start, end)}</b>);
    at = end;
  }
  pieces.push(text.slice(at));
  return <>{pieces}</>;
}
