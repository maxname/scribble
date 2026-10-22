import {
  IconAt,
  IconClearFormatting,
  IconLink,
  IconList,
  IconListNumbers,
  IconMinus,
  IconPlus,
  IconSquareCheck,
  IconUnlink,
} from "@tabler/icons-react";
import { cn } from "cn";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CustomColor, colorName, RecentEmpty } from "./ColorPicker";
import type { CanvasEditor } from "./editor";
import { ParagraphGaps } from "./ParagraphGaps";
import {
  type ActiveMarks,
  activeMarks,
  cssColorToHex,
  fontSizeAt,
  highlightAt,
  linkAt,
  paragraphAfter,
  paragraphElements,
  sameColor,
  selectedParagraphs,
  setFontSize,
  setParagraphAfter,
  toggleChecklist,
  toggleCode,
} from "./rich-dom";
import { hrefFromInput } from "./rich-text";
import { STICKER_TONES, type StickerColor } from "./sticker";
import { FONT_SIZES, normalizeHex, PALETTE, textColorCss } from "./style";
import { useParagraphState } from "./text-editing";

export const NONE: ActiveMarks = {
  check: false,
  b: false,
  i: false,
  u: false,
  s: false,
  code: false,
  bullet: false,
  number: false,
  link: false,
};

// «Текст палитры»: the label's own colour, the deep row of the palette, then
// graphite and the palette's hues. «Заливки палитры»: none, the pastel row,
// then a stronger pastel row.
const TEXT_SWATCHES: (string | null)[] = [
  null,
  ...PALETTE.slice(17, 24).map((swatch) => swatch.value),
  PALETTE[16]?.value ?? "#57504b",
  ...PALETTE.slice(1, 8).map((swatch) => swatch.value),
];
const HIGHLIGHT_SWATCHES: (string | null)[] = [
  null,
  ...PALETTE.slice(9, 16).map((swatch) => swatch.value),
  "#e9e5e2",
  "#e4dfdb",
  "#d3e0f7",
  "#cfe8da",
  "#f9d9c0",
  "#f7e7ae",
  "#f6cfcb",
  "#ded2f7",
];

// Colours applied lately with each button (this browser), newest first.
const RECENT_MAX = 8;
const useRecentTextColors = create<{
  text: string[];
  highlight: string[];
  add(kind: "text" | "highlight", color: string): void;
}>()(
  persist(
    (set) => ({
      text: [],
      highlight: [],
      add: (kind, color) =>
        set((state) => ({
          [kind]: [color, ...state[kind].filter((other) => other !== color)].slice(0, RECENT_MAX),
        })),
    }),
    {
      name: "scribble-recent-text-colors",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ text, highlight }) => ({ text, highlight }),
    },
  ),
);

// The formatting toolbar over a block whose text is being edited: marks,
// colours, lists, link, clear. It works on the editable element's selection
// with the browser's editing commands; buttons keep the focus in the text.
// While a sticker is edited the bar is its own short one (sticker.ts): bold,
// italic, tasks, bullets, a mention, and its colours.
export interface StickerBar {
  color: StickerColor;
  members: readonly { id: string; name: string }[];
}

const BAR_COLORS: StickerColor[] = ["yellow", "pink", "blue", "green"];

export function TextToolbar({
  editor,
  sticker = null,
}: {
  editor: CanvasEditor;
  sticker?: StickerBar | null;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const saved = useRef<Range | null>(null);
  const [marks, setMarks] = useState<ActiveMarks>(NONE);
  // The selection's colours (as #rrggbb; null: the label's own / none).
  const [colors, setColors] = useState<{ text: string | null; highlight: string | null }>({
    text: null,
    highlight: null,
  });
  // The caret's paragraph (its gap is highlighted).
  const [current, setCurrent] = useState<number | null>(null);
  const [size, setSize] = useState(() => editor.editingFontSize());
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState("");
  const element = editor.richEditingElement();

  // Follows the block on screen (pan, zoom, growing text) without re-rendering:
  // placed again whenever the canvas is drawn, or the bar changes size.
  useEffect(() => {
    const place = () => {
      const box = editor.editingScreenBox();
      const bar = barRef.current;
      const hint = hintRef.current;
      if (box && bar && hint) {
        const width = bar.offsetWidth;
        // A sticker's bar sits at its top-left corner, close above it.
        const left = Math.max(8, sticker ? box.x : box.x + box.width / 2 - width / 2);
        const top = box.y - bar.offsetHeight - (sticker ? 8 : 16);
        bar.style.transform = `translate(${Math.round(left)}px, ${Math.round(Math.max(8, top))}px)`;
        hint.style.transform = `translate(${Math.round(box.x)}px, ${Math.round(box.y + box.height + 6)}px)`;
      }
    };
    place();
    const resized = new ResizeObserver(place);
    if (barRef.current) resized.observe(barRef.current);
    const stop = editor.onFrame(place);
    return () => {
      stop();
      resized.disconnect();
    };
  }, [editor, sticker]);

  // What the toolbar and the panel show for the selection: pressed marks,
  // size, colours, and the paragraphs under it (their space after).
  const refresh = (root: HTMLElement) => {
    setMarks(activeMarks(root));
    setSize(fontSizeAt(root, editor.editingFontSize()));
    const style = editor.editingStyle();
    const base = textColorCss(style);
    const query = (name: string) => {
      try {
        return cssColorToHex(document.queryCommandValue(name));
      } catch {
        return null;
      }
    };
    // A clear text colour (alpha 0) is the words' own.
    const text = query("foreColor");
    setColors({
      text: text && !sameColor(text, base) ? text : null,
      // From the editable only: none is «Нет», not the canvas behind it.
      highlight: highlightAt(root),
    });
    const all = paragraphElements(root);
    const selected = selectedParagraphs(root);
    const first = selected[0] ? all.indexOf(selected[0]) : -1;
    setCurrent(first === -1 ? null : first);
    const inner = selected.filter((el) => el !== all.at(-1));
    if (inner.length === 0) {
      useParagraphState.getState().set(null);
      return;
    }
    const values = new Set(inner.map((el) => paragraphAfter(el) ?? style.paragraphSpacing));
    useParagraphState.getState().set({
      value: values.size === 1 ? ([...values][0] as number) : null,
      index: first,
      count: all.length,
      apply: (after) =>
        run(() => {
          for (const el of selectedParagraphs(root)) setParagraphAfter(el, after);
        }),
    });
  };

  // The latest render's refresh, for the selection listener.
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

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
          refreshRef.current(element);
        }
      }
    };
    document.addEventListener("selectionchange", update);
    update();
    return () => document.removeEventListener("selectionchange", update);
  }, [element]);

  // Off the panel when editing ends.
  useEffect(() => () => useParagraphState.getState().set(null), []);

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
    const selection2 = window.getSelection();
    if (selection2 && selection2.rangeCount > 0)
      saved.current = selection2.getRangeAt(0).cloneRange();
    refresh(element);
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
          Digit9: () =>
            run(() =>
              toggleChecklist(
                element,
                textColorCss(editor.editingStyle()),
                editor.editingFontSize(),
              ),
            ),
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
        {sticker ? (
          <StickerTools
            editor={editor}
            sticker={sticker}
            marks={marks}
            exec={exec}
            run={run}
            element={element}
          />
        ) : (
          <>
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
            <ColorMenu
              kind="text"
              title="Цвет текста"
              section="Текст палитры"
              swatches={TEXT_SWATCHES}
              base={textColorCss(editor.editingStyle())}
              value={colors.text}
              trigger={
                <span className="flex flex-col items-center leading-none">
                  <span className="font-semibold text-[13px]">А</span>
                  <span
                    className="mt-px h-0.75 w-3.5 rounded-[1px]"
                    style={{
                      background: colors.text ?? textColorCss(editor.editingStyle()),
                    }}
                  />
                </span>
              }
              onPick={(value) =>
                run(() => {
                  // The label's own colour is no mark (read back as none).
                  const color = value ?? textColorCss(editor.editingStyle());
                  // A translucent colour goes in a span's style: Chrome's
                  // <font color> reads no alpha and shows something else.
                  const translucent = /^#[0-9a-f]{8}$/i.test(color) || color.startsWith("rgba");
                  document.execCommand("styleWithCSS", false, String(translucent));
                  document.execCommand("foreColor", false, color);
                })
              }
            />
            <ColorMenu
              kind="highlight"
              title="Выделение текста"
              section="Заливки палитры"
              swatches={HIGHLIGHT_SWATCHES}
              value={colors.highlight}
              trigger={
                <span
                  className="size-3.5 rounded-[3px] border border-[#d2ae3c]"
                  style={{ background: colors.highlight ?? "#fcf3d2" }}
                />
              }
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
          </>
        )}
      </div>
      {!sticker && (
        <ParagraphGaps
          editor={editor}
          element={element}
          current={current}
          onChange={() => refresh(element)}
        />
      )}
      {/* On the canvas itself (paper in both themes, surface.ts). */}
      <div
        ref={hintRef}
        hidden={!!sticker}
        className="pointer-events-none absolute top-0 left-0 z-10 whitespace-nowrap text-[10.5px] text-document-muted-foreground"
      >
        Enter — новый абзац · Shift Enter — перенос строки · Esc — завершить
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

// The sticker's bar: Ж К ☐ • @ and its colours (the design's mini panel).
function StickerTools({
  editor,
  sticker,
  marks,
  exec,
  run,
  element,
}: {
  editor: CanvasEditor;
  sticker: StickerBar;
  marks: ActiveMarks;
  exec(name: string, value?: string): () => void;
  run(command: () => void): void;
  element: HTMLDivElement;
}) {
  const [mentionOpen, setMentionOpen] = useState(false);
  const [query, setQuery] = useState("");
  const style = editor.editingStyle();
  const found = sticker.members.filter((member) =>
    member.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const mention = (name: string) => {
    setMentionOpen(false);
    setQuery("");
    run(() =>
      document.execCommand(
        "insertHTML",
        false,
        `<span style="background-color: rgba(255, 255, 255, 0.65); font-weight: 600">@${escapeHtml(name)}</span>&nbsp;`,
      ),
    );
  };
  return (
    <>
      <Tool label="Жирный" keys="⌘B" active={marks.b} onClick={exec("bold")}>
        <span className="font-bold">Ж</span>
      </Tool>
      <Tool label="Курсив" keys="⌘I" active={marks.i} onClick={exec("italic")}>
        <span className="font-serif italic">К</span>
      </Tool>
      <Tool
        label="Список задач"
        keys="⇧⌘9"
        active={marks.check}
        onClick={() => run(() => toggleChecklist(element, textColorCss(style), style.fontSize))}
      >
        <Icon icon={IconSquareCheck} className="size-3.75" />
      </Tool>
      <Tool
        label="Маркированный список"
        keys="⇧⌘8"
        active={marks.bullet}
        onClick={exec("insertUnorderedList")}
      >
        <Icon icon={IconList} className="size-3.75" />
      </Tool>
      <Popover open={mentionOpen} onOpenChange={setMentionOpen}>
        <Tooltip>
          <TooltipTrigger
            render={
              <PopoverTrigger
                render={
                  <button
                    type="button"
                    aria-label="Упомянуть участника"
                    className={toolClass(false)}
                  />
                }
              />
            }
          >
            <Icon icon={IconAt} className="size-3.75" />
          </TooltipTrigger>
          <TooltipContent>Упомянуть участника</TooltipContent>
        </Tooltip>
        <PopoverContent data-text-toolbar className="w-60 gap-1 p-1.5" finalFocus={false}>
          <Input
            autoFocus
            aria-label="Кого упомянуть"
            placeholder="Участник проекта"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && found[0]) {
                event.preventDefault();
                mention(found[0].name);
              }
              if (event.key === "Escape") {
                event.preventDefault();
                setMentionOpen(false);
                run(() => {});
              }
            }}
          />
          <div className="flex max-h-48 flex-col overflow-y-auto">
            {found.map((member) => (
              <button
                key={member.id}
                type="button"
                className="rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-muted"
                onClick={() => mention(member.name)}
              >
                {member.name}
              </button>
            ))}
            {found.length === 0 && (
              <span className="px-2 py-1.5 text-[12.5px] text-muted-foreground">
                Никого не нашлось
              </span>
            )}
          </div>
        </PopoverContent>
      </Popover>
      <Divider />
      {BAR_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          aria-label={STICKER_TONES[color].name}
          aria-pressed={sticker.color === color}
          title={STICKER_TONES[color].name}
          className="mx-0.5 size-3.5 rounded-full border border-[rgb(40_33_29/.15)] aria-pressed:shadow-[0_0_0_1.5px_var(--card),0_0_0_3px_var(--ring)]"
          style={{ background: STICKER_TONES[color].fill }}
          onClick={() => editor.setStickerNote({ color })}
        />
      ))}
    </>
  );
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// A colour button and its popover: the palette (null: the label's own
// colour, or no highlight), recent colours, a custom colour (full picker
// behind the rainbow button) and its HEX. The popover does not take the
// focus, so the text keeps its selection; the HEX field may.
function ColorMenu({
  kind,
  title,
  section,
  swatches,
  base,
  value,
  trigger,
  onPick,
}: {
  kind: "text" | "highlight";
  title: string;
  section: string;
  swatches: readonly (string | null)[];
  // What null looks like (text: the label's colour).
  base?: string;
  value: string | null;
  trigger: ReactNode;
  onPick(value: string | null): void;
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const recent = useRecentTextColors((state) => state[kind]);
  const addRecent = useRecentTextColors((state) => state.add);
  // A custom colour being dragged is remembered once, when the popover closes.
  const picked = useRef<string | null>(null);
  const pick = (next: string | null, close = true) => {
    if (close) {
      if (next) addRecent(kind, next);
      picked.current = null;
      setOpen(false);
    } else {
      picked.current = next;
    }
    onPick(next);
  };
  const shown = value ?? base ?? "#ffffff";
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setCustom(false);
          if (picked.current) addRecent(kind, picked.current);
          picked.current = null;
        }
      }}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <button
                  type="button"
                  aria-label={title}
                  className={cn(toolClass(false), open && "bg-accent")}
                />
              }
            />
          }
        >
          {trigger}
        </TooltipTrigger>
        <TooltipContent>{title}</TooltipContent>
      </Tooltip>
      <PopoverContent
        data-text-toolbar
        initialFocus={false}
        finalFocus={false}
        className="w-59 gap-2 rounded-xl p-3"
        onMouseDown={(event) => {
          if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
        }}
      >
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[13px]">{title}</span>
          <span className="text-[11px] text-muted-foreground">к выделенному</span>
        </div>
        <span className="mt-0.5 text-[11px] text-muted-foreground">{section}</span>
        <SwatchGrid swatches={swatches} base={base} value={value} onPick={(next) => pick(next)} />
        <span className="mt-0.5 text-[11px] text-muted-foreground">Последние</span>
        {recent.length > 0 ? (
          <SwatchGrid swatches={recent} value={value} onPick={(next) => pick(next)} />
        ) : (
          <RecentEmpty />
        )}
        <div className="-mx-3 my-0.5 h-px bg-border" />
        <div className="flex gap-1.5">
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label="Свой цвет"
                  aria-pressed={custom}
                  onClick={() => setCustom((on) => !on)}
                  className={cn(
                    "size-8 shrink-0 rounded-lg border border-input bg-[conic-gradient(#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)] shadow-[inset_0_0_0_3px_var(--popover)] outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                    custom && "ring-2 ring-ring",
                  )}
                />
              }
            />
            <TooltipContent>Свой цвет</TooltipContent>
          </Tooltip>
          <HexInput key={shown} value={shown} onCommit={(hex) => pick(hex)} />
        </div>
        {custom ? (
          <CustomColor compact value={shown} onChange={(next) => pick(next, false)} />
        ) : (
          <span className="text-[11px] text-muted-foreground leading-[1.4]">
            Радужная кнопка открывает полный выбор цвета с ползунками.
          </span>
        )}
      </PopoverContent>
    </Popover>
  );
}

// «Нет»: white crossed out with a red diagonal.
const NO_COLOR =
  "linear-gradient(to top right, transparent calc(50% - 1px), #d82c20 calc(50% - 1px), #d82c20 calc(50% + 1px), transparent calc(50% + 1px)), #fff";

function SwatchGrid({
  swatches,
  base,
  value,
  onPick,
}: {
  swatches: readonly (string | null)[];
  base?: string;
  value: string | null;
  onPick(value: string | null): void;
}) {
  return (
    <div className="grid grid-cols-[repeat(8,22px)] justify-between gap-y-1.5">
      {swatches.map((swatch) => {
        const name = swatch === null ? (base ? "Обычный" : "Нет") : colorName(swatch);
        const selected =
          swatch === value ||
          (swatch !== null && value !== null && swatch.toLowerCase() === value.toLowerCase());
        return (
          <Tooltip key={swatch ?? "none"}>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={name}
                  aria-pressed={selected}
                  onClick={() => onPick(swatch)}
                  className={cn(
                    "size-5.5 rounded-[5px] border border-foreground/12 outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                    selected && "shadow-[0_0_0_2px_var(--popover),0_0_0_3.5px_var(--ring)]",
                  )}
                  style={{ background: swatch ?? base ?? NO_COLOR }}
                />
              }
            />
            <TooltipContent>{name}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}

// "#RRGGBB" typed in; applied on Enter or leaving the field.
function HexInput({ value, onCommit }: { value: string; onCommit(hex: string): void }) {
  const [draft, setDraft] = useState(value.replace("#", "").slice(0, 6).toUpperCase());
  const commit = () => {
    const hex = normalizeHex(draft);
    if (hex && hex.slice(0, 7).toLowerCase() !== value.slice(0, 7).toLowerCase()) {
      onCommit(hex.slice(0, 7));
    }
  };
  return (
    <div className="flex h-8 min-w-0 flex-1 items-center gap-0.5 rounded-lg border border-input bg-background px-2 font-mono text-[13px] inset-shadow-field focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
      <span className="text-muted-foreground">#</span>
      <input
        aria-label="Цвет в HEX"
        value={draft}
        spellCheck={false}
        maxLength={7}
        onChange={(event) => setDraft(event.target.value.replace(/[^0-9a-f#]/gi, "").toUpperCase())}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
        className="w-0 min-w-0 flex-1 bg-transparent uppercase outline-none"
      />
    </div>
  );
}
