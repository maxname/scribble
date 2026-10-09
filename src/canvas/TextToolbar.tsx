import {
  IconClearFormatting,
  IconLink,
  IconList,
  IconListNumbers,
  IconMinus,
  IconPlus,
  IconUnlink,
} from "@tabler/icons-react";
import { cn } from "cn";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { CanvasEditor } from "./editor";
import {
  type ActiveMarks,
  activeMarks,
  fontSizeAt,
  linkAt,
  setFontSize,
  toggleCode,
} from "./rich-dom";
import { hrefFromInput } from "./rich-text";
import { FONT_SIZES, PALETTE } from "./style";

const NONE: ActiveMarks = {
  b: false,
  i: false,
  u: false,
  s: false,
  code: false,
  bullet: false,
  number: false,
  link: false,
};

// Text colours: the deep row of the palette; highlights: the pastel row.
const TEXT_COLORS = PALETTE.slice(16, 24);
const HIGHLIGHTS = PALETTE.slice(9, 16);

// The formatting toolbar over a block whose text is being edited: marks,
// colours, lists, link, clear. It works on the editable element's selection
// with the browser's editing commands; buttons keep the focus in the text.
export function TextToolbar({ editor }: { editor: CanvasEditor }) {
  const barRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const saved = useRef<Range | null>(null);
  const [marks, setMarks] = useState<ActiveMarks>(NONE);
  const [color, setColor] = useState<string | null>(null);
  const [size, setSize] = useState(() => editor.editingFontSize());
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState("");
  const element = editor.richEditingElement();

  // Follows the block on screen (pan, zoom, growing text) without re-rendering.
  useEffect(() => {
    let frame = 0;
    const place = () => {
      const box = editor.editingScreenBox();
      const bar = barRef.current;
      const hint = hintRef.current;
      if (box && bar && hint) {
        const width = bar.offsetWidth;
        const left = Math.max(8, box.x + box.width / 2 - width / 2);
        const top = box.y - bar.offsetHeight - 16;
        bar.style.transform = `translate(${Math.round(left)}px, ${Math.round(Math.max(8, top))}px)`;
        hint.style.transform = `translate(${Math.round(box.x)}px, ${Math.round(box.y + box.height + 6)}px)`;
      }
      frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [editor]);

  // Pressed buttons follow the selection; the selection is remembered so a
  // popover can put it back.
  useEffect(() => {
    if (!element) return;
    const update = () => {
      const selection = window.getSelection();
      if (selection && selection.rangeCount > 0) {
        const range = selection.getRangeAt(0);
        if (element.contains(range.commonAncestorContainer)) {
          saved.current = range.cloneRange();
          setMarks(activeMarks(element));
          setSize(fontSizeAt(element, editor.editingFontSize()));
        }
      }
    };
    document.addEventListener("selectionchange", update);
    update();
    return () => document.removeEventListener("selectionchange", update);
  }, [element, editor]);

  // Shortcuts not built into contenteditable (⌘B/I/U are); the handler is
  // the latest render's (see below).
  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    if (!element) return;
    const listener = (event: KeyboardEvent) => onKey.current(event);
    element.addEventListener("keydown", listener);
    return () => element.removeEventListener("keydown", listener);
  }, [element]);

  if (!element) return null;

  // Runs a command on the text's selection and saves the result.
  const run = (command: () => void) => {
    element.focus();
    const selection = window.getSelection();
    if (saved.current && selection) {
      selection.removeAllRanges();
      selection.addRange(saved.current);
    }
    command();
    editor.commitRichEdit();
    setMarks(activeMarks(element));
    setSize(fontSizeAt(element, editor.editingFontSize()));
  };
  // A size step up or down: the selected text's size, or with nothing
  // selected the whole label's.
  const stepSize = (direction: 1 | -1) => {
    const next =
      direction > 0
        ? (FONT_SIZES.find((value) => value > size) ?? FONT_SIZES.at(-1))
        : (FONT_SIZES.findLast((value) => value < size) ?? FONT_SIZES[0]);
    if (next === undefined || next === size) return;
    const range = saved.current;
    if (range && !range.collapsed) {
      run(() => setFontSize(element, next));
    } else {
      editor.applyStyle({ fontSize: next });
      setSize(next);
      element.focus();
    }
  };
  const exec = (name: string, value?: string) => () =>
    run(() => {
      document.execCommand("styleWithCSS", false, String(name === "hiliteColor"));
      document.execCommand(name, false, value);
    });
  const toggleLink = () => {
    const current = linkAt(element);
    setHref(current?.getAttribute("href") ?? "");
    setLinkOpen(true);
  };

  const clear = () =>
    run(() => {
      document.execCommand("removeFormat");
      document.execCommand("unlink");
    });
  onKey.current = (event) => {
    if (!(event.metaKey || event.ctrlKey)) return;
    const shift = event.shiftKey;
    const actions: Record<string, () => void> = shift
      ? {
          KeyX: exec("strikeThrough"),
          Digit7: exec("insertOrderedList"),
          Period: () => stepSize(1),
          Comma: () => stepSize(-1),
          Digit8: exec("insertUnorderedList"),
        }
      : {
          KeyE: () => run(() => toggleCode(element)),
          KeyK: toggleLink,
          Backslash: clear,
        };
    const action = actions[event.code];
    if (action) {
      event.preventDefault();
      action();
    }
  };
  const applyLink = (value: string | null) => {
    setLinkOpen(false);
    const address = value === null ? null : hrefFromInput(value);
    run(() => {
      if (address) document.execCommand("createLink", false, address);
      else document.execCommand("unlink");
    });
  };

  return (
    <>
      <div
        ref={barRef}
        data-text-toolbar
        role="toolbar"
        aria-label="Форматирование текста"
        className="absolute top-0 left-0 z-10 flex items-center gap-px whitespace-nowrap rounded-[10px] border bg-card p-0.75 text-[13px] text-foreground shadow-toolbar"
        onMouseDown={(event) => {
          // Clicks keep the focus (and the selection) in the text.
          if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
        }}
      >
        <div className="mr-0.75 flex h-7 items-stretch overflow-hidden rounded-md border border-input bg-background">
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label="Уменьшить текст"
                  disabled={size <= (FONT_SIZES[0] ?? 0)}
                  className="flex w-5 items-center justify-center border-input border-r text-muted-foreground outline-none hover:bg-muted hover:text-foreground disabled:opacity-40"
                  onClick={() => stepSize(-1)}
                />
              }
            >
              <Icon icon={IconMinus} className="size-2.5" stroke={3} />
            </TooltipTrigger>
            <TooltipContent>
              Меньше <Kbd>⇧⌘,</Kbd>
            </TooltipContent>
          </Tooltip>
          <span
            role="status"
            aria-label="Размер текста"
            className="flex w-7.5 items-center justify-center text-[12.5px] tabular-nums"
          >
            {size}
          </span>
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label="Увеличить текст"
                  disabled={size >= (FONT_SIZES.at(-1) ?? 0)}
                  className="flex w-5 items-center justify-center border-input border-l text-muted-foreground outline-none hover:bg-muted hover:text-foreground disabled:opacity-40"
                  onClick={() => stepSize(1)}
                />
              }
            >
              <Icon icon={IconPlus} className="size-2.5" stroke={3} />
            </TooltipTrigger>
            <TooltipContent>
              Больше <Kbd>⇧⌘.</Kbd>
            </TooltipContent>
          </Tooltip>
        </div>
        <span aria-hidden className="mr-0.75 h-4.5 w-px bg-border" />
        <Tool label="Жирный" keys="⌘B" active={marks.b} onClick={exec("bold")}>
          <span className="font-bold">Ж</span>
        </Tool>
        <Tool label="Курсив" keys="⌘I" active={marks.i} onClick={exec("italic")}>
          <span className="font-serif italic">К</span>
        </Tool>
        <Tool label="Подчёркнутый" keys="⌘U" active={marks.u} onClick={exec("underline")}>
          <span className="underline">Ч</span>
        </Tool>
        <Tool label="Зачёркнутый" keys="⇧⌘X" active={marks.s} onClick={exec("strikeThrough")}>
          <span className="line-through">З</span>
        </Tool>
        <Tool
          label="Код"
          keys="⌘E"
          active={marks.code}
          onClick={() => run(() => toggleCode(element))}
        >
          <span className="font-medium font-mono text-xs">&lt;/&gt;</span>
        </Tool>
        <Divider />
        <SwatchMenu
          label="Цвет текста"
          trigger={
            <span className="flex flex-col items-center leading-none">
              <span className="font-semibold text-[13px]">А</span>
              <span
                className="mt-px h-0.75 w-3.5 rounded-[1px]"
                style={{ background: color ?? "#1d4ed8" }}
              />
            </span>
          }
          swatches={[
            { value: null, name: "Обычный" },
            ...TEXT_COLORS.map((swatch) => ({ value: swatch.value, name: swatch.name })),
          ]}
          onPick={(value) => {
            if (value) setColor(value);
            run(() => {
              if (value) {
                document.execCommand("styleWithCSS", false, "false");
                document.execCommand("foreColor", false, value);
              } else {
                document.execCommand("foreColor", false, element.style.color || "#28211d");
              }
            });
          }}
        />
        <SwatchMenu
          label="Выделение"
          trigger={<span className="size-3.5 rounded-[3px] border border-[#d2ae3c] bg-[#fcf3d2]" />}
          swatches={[
            { value: null, name: "Без выделения" },
            ...HIGHLIGHTS.map((swatch) => ({ value: swatch.value, name: swatch.name })),
          ]}
          onPick={(value) =>
            run(() => {
              document.execCommand("styleWithCSS", false, "true");
              document.execCommand("hiliteColor", false, value ?? "transparent");
            })
          }
        />
        <Divider />
        <Tool
          label="Маркированный список"
          keys="⇧⌘8"
          active={marks.bullet}
          onClick={exec("insertUnorderedList")}
        >
          <Icon icon={IconList} className="size-3.75" />
        </Tool>
        <Tool
          label="Нумерованный список"
          keys="⇧⌘7"
          active={marks.number}
          onClick={exec("insertOrderedList")}
        >
          <Icon icon={IconListNumbers} className="size-3.75" />
        </Tool>
        <Divider />
        <Popover open={linkOpen} onOpenChange={setLinkOpen}>
          <Tooltip>
            <TooltipTrigger
              render={
                <PopoverTrigger
                  render={
                    <button
                      type="button"
                      aria-label="Ссылка"
                      aria-pressed={marks.link}
                      className={toolClass(marks.link)}
                      onClick={(event) => {
                        event.preventDefault();
                        toggleLink();
                      }}
                    />
                  }
                />
              }
            >
              <Icon icon={IconLink} className="size-3.75" />
            </TooltipTrigger>
            <TooltipContent>
              Ссылка <Kbd>⌘K</Kbd>
            </TooltipContent>
          </Tooltip>
          <PopoverContent data-text-toolbar className="w-72 gap-2" finalFocus={false}>
            <form
              className="flex gap-1.5"
              onSubmit={(event) => {
                event.preventDefault();
                applyLink(href);
              }}
            >
              <Input
                autoFocus
                aria-label="Адрес ссылки"
                placeholder="https://…"
                value={href}
                onChange={(event) => setHref(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setLinkOpen(false);
                    run(() => {});
                  }
                }}
              />
              <Button type="submit" disabled={!hrefFromInput(href)}>
                Готово
              </Button>
            </form>
            {marks.link && (
              <Button variant="ghost" className="justify-start" onClick={() => applyLink(null)}>
                <Icon icon={IconUnlink} data-icon="inline-start" />
                Убрать ссылку
              </Button>
            )}
            <p className="text-muted-foreground text-xs">
              ⌘/Ctrl+клик по ссылке на холсте открывает её
            </p>
          </PopoverContent>
        </Popover>
        <Tool label="Очистить формат" keys="⌘\" active={false} onClick={clear}>
          <Icon icon={IconClearFormatting} className="size-3.75" />
        </Tool>
      </div>
      <div
        ref={hintRef}
        className="pointer-events-none absolute top-0 left-0 z-10 whitespace-nowrap text-[10.5px] text-muted-foreground"
      >
        Enter — новая строка · Esc — завершить
      </div>
    </>
  );
}

function toolClass(active: boolean) {
  return cn(
    "flex h-7 min-w-7 items-center justify-center gap-1 rounded-md px-1.25 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
    active ? "bg-primary/13 text-primary" : "text-secondary-foreground hover:bg-muted",
  );
}

function Tool({
  label,
  keys,
  active,
  onClick,
  children,
}: {
  label: string;
  keys: string;
  active: boolean;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            aria-pressed={active}
            className={toolClass(active)}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>
        {label} <Kbd>{keys}</Kbd>
      </TooltipContent>
    </Tooltip>
  );
}

function Divider() {
  return <span aria-hidden className="mx-0.75 h-4.5 w-px bg-border" />;
}

// A colour button with a popover of swatches (null: take the colour off).
// The popover does not take the focus, so the text keeps its selection.
function SwatchMenu({
  label,
  trigger,
  swatches,
  onPick,
}: {
  label: string;
  trigger: ReactNode;
  swatches: { value: string | null; name: string }[];
  onPick(value: string | null): void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={<button type="button" aria-label={label} className={toolClass(false)} />}
            />
          }
        >
          {trigger}
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <PopoverContent
        data-text-toolbar
        initialFocus={false}
        finalFocus={false}
        className="w-auto p-1.5"
        onMouseDown={(event) => event.preventDefault()}
      >
        <div className="grid grid-cols-4 gap-1">
          {swatches.map((swatch) => (
            <Tooltip key={swatch.name}>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label={swatch.name}
                    className="flex size-7 items-center justify-center rounded-md outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
                    onClick={() => {
                      setOpen(false);
                      onPick(swatch.value);
                    }}
                  />
                }
              >
                <span
                  className={cn(
                    "size-4.5 rounded-[4px] border border-black/10",
                    swatch.value === null &&
                      "bg-[linear-gradient(135deg,transparent_45%,#de8a84_45%,#de8a84_55%,transparent_55%)]",
                  )}
                  style={swatch.value ? { background: swatch.value } : undefined}
                />
              </TooltipTrigger>
              <TooltipContent>{swatch.name}</TooltipContent>
            </Tooltip>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
