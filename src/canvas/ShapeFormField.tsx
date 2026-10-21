import { IconChevronDown, IconSearch, IconSelector, IconX } from "@tabler/icons-react";
import { cn } from "cn";
import { useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { KeyCap } from "./palette-ui";
import { panelAnchor } from "./panel-anchor";
import { ShapeGlyph, useRecentShapes } from "./ShapeGlyph";
import { SHAPE_CATEGORIES, type ShapeId, searchShapes, shapeInfo } from "./shapes";

// The panel's «Форма» for blocks: the current form, and a popover with every
// form by group (the basic ones first). Text, icons, connections and style
// stay; line ends move to the new outline.
// `bar`: just the form's outline and a chevron (the block's mini bar).
export function ShapeFormField({
  value,
  disabled,
  onChange,
  bar = false,
}: {
  value: ShapeId;
  disabled: boolean;
  onChange(id: ShapeId): void;
  bar?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // In the panel: beside the panel, as the design draws it.
  const anchor = useMemo(() => panelAnchor(() => trigger.current), []);
  const addRecent = useRecentShapes((state) => state.add);
  const matches = searchShapes(query);
  return (
    <div className="flex items-center gap-2">
      {!bar && <span className="w-18 flex-none text-muted-foreground text-xs">Форма</span>}
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
        }}
      >
        <PopoverTrigger
          render={
            <button
              type="button"
              disabled={disabled}
              ref={trigger}
              aria-label={`Форма блока: ${shapeInfo(value).name}`}
              title={bar ? `Форма: ${shapeInfo(value).name}` : undefined}
              className={cn(
                bar
                  ? "flex h-7 items-center gap-1.25 rounded-md px-1.75 text-foreground outline-none hover:bg-muted"
                  : "flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg border border-input bg-background pr-1.5 pl-2 text-[13px] inset-shadow-field outline-none disabled:opacity-50",
                open && (bar ? "bg-muted" : "border-ring ring-3 ring-ring/18"),
              )}
            />
          }
        >
          {/* The form's outline, then (in the panel) its name — cut when
              long, whole in the tooltip — and the chevron (the design). */}
          <ShapeGlyph
            id={value}
            width={18}
            height={11}
            mono
            className="flex-none text-foreground"
          />
          {!bar && (
            <span title={shapeInfo(value).name} className="min-w-0 flex-1 truncate text-left">
              {shapeInfo(value).name}
            </span>
          )}
          <Icon
            icon={bar ? IconChevronDown : IconSelector}
            className={cn("flex-none text-muted-foreground", bar ? "size-2.5" : "size-3.5")}
          />
        </PopoverTrigger>
        <PopoverContent
          side={bar ? "bottom" : "left"}
          anchor={bar ? undefined : anchor}
          align="start"
          sideOffset={8}
          className="w-68 gap-2 rounded-xl p-3"
          initialFocus={search}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[13px]">Форма блока</span>
            <button
              type="button"
              aria-label="Закрыть"
              onClick={() => setOpen(false)}
              className="flex size-5 items-center justify-center rounded text-muted-foreground hover:text-foreground"
            >
              <Icon icon={IconX} className="size-3.5" />
            </button>
          </div>
          <label className="flex h-8 items-center gap-2 rounded-lg border border-input bg-background pr-2 pl-2.5 text-[13px] inset-shadow-field focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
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
          <div className="-mx-3 flex max-h-[min(60vh,440px)] flex-col gap-2 overflow-y-auto px-3">
            {SHAPE_CATEGORIES.map((category) => {
              const items = matches.filter((m) => m.shape.category === category.id);
              if (items.length === 0) return null;
              return (
                <div key={category.id} className="flex flex-col gap-1.5">
                  <span className="mt-0.5 font-semibold text-[11px] text-muted-foreground">
                    {category.name}
                  </span>
                  <div className="grid grid-cols-5 gap-1">
                    {items.map(({ shape }) => (
                      <Tooltip key={shape.id}>
                        <TooltipTrigger
                          render={
                            <button
                              type="button"
                              aria-label={shape.name}
                              aria-pressed={shape.id === value}
                              onClick={() => {
                                addRecent(shape.id);
                                onChange(shape.id);
                                setOpen(false);
                              }}
                              className={cn(
                                "flex h-9 items-center justify-center rounded-md outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
                                shape.id === value && "bg-ring/12 ring-1 ring-ring",
                              )}
                            />
                          }
                        >
                          <ShapeGlyph id={shape.id} width={34} height={22} />
                        </TooltipTrigger>
                        <TooltipContent>{shape.name}</TooltipContent>
                      </Tooltip>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
