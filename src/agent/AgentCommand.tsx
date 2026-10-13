import { IconMessageQuestion, IconSparkles } from "@tabler/icons-react";
import { cn } from "cn";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { KeyCap } from "@/canvas/ShapeLibrary";
import { Icon } from "@/components/icon";

const FOR_SELECTION = [
  "Объяснить, что делают эти элементы",
  "Найти проблемы в выделенном",
  "Предложить подписи для связей между ними",
];
const FOR_PAGE = [
  "Что можно улучшить на этой схеме?",
  "Опиши схему в двух абзацах",
  "Найди блоки без связей",
];

const plural = (n: number) =>
  n % 10 === 1 && n % 100 !== 11
    ? "элемент"
    : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)
      ? "элемента"
      : "элементов";

// ⌘K on the canvas: a question to the agent about the selection (or the
// page), right under it. ↵ asks — what was typed, else the highlighted
// suggestion — and the answer comes in the agent panel; Esc closes.
export function AgentCommand({
  around,
  selected,
  onAsk,
  onClose,
}: {
  // The selection's box in canvas px (inside the canvas container), or null
  // for the whole page (the bar then sits at the top).
  around: { x: number; y: number; width: number; height: number } | null;
  selected: number;
  onAsk(text: string): void;
  onClose(): void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const suggestions = selected > 0 ? FOR_SELECTION : FOR_PAGE;
  const [place, setPlace] = useState({ left: 0, top: 0 });
  // Centred under the selection, else above it, else at the canvas' top;
  // kept inside the canvas.
  useLayoutEffect(() => {
    const el = panel.current;
    const parent = el?.offsetParent as HTMLElement | null;
    if (!el || !parent) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    const room = parent.clientHeight - 8;
    const centre = around ? around.x + around.width / 2 : parent.clientWidth / 2;
    const below = around ? around.y + around.height + 12 : 48;
    const above = around ? around.y - 12 - h : -1;
    const top = below + h <= room ? below : above >= 8 ? above : 48;
    const left = Math.min(Math.max(8, centre - w / 2), parent.clientWidth - w - 8);
    setPlace((p) => (p.left === left && p.top === top ? p : { left, top }));
  });
  useEffect(() => input.current?.focus({ preventScroll: true }), []);

  const ask = (text: string | undefined) => {
    const question = text?.trim();
    if (question) onAsk(question);
  };

  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Спросить агента"
      className="absolute z-20 flex w-80 flex-col rounded-[11px] border bg-popover p-1.5 text-[13px] text-popover-foreground shadow-float"
      style={place}
    >
      <label className="flex h-9.5 items-center gap-2 rounded-lg bg-card px-2 ring-[1.5px] ring-ring ring-inset">
        <Icon icon={IconSparkles} className="size-4 shrink-0 text-primary" />
        <input
          ref={input}
          value={query}
          aria-label="Вопрос агенту"
          placeholder={selected > 0 ? "Спросите о выделенном…" : "Спросите о схеме…"}
          onChange={(event) => setQuery(event.target.value)}
          onBlur={onClose}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const step = event.key === "ArrowDown" ? 1 : -1;
              setActive((i) => (i + step + suggestions.length) % suggestions.length);
            } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              ask(query.trim() ? query : suggestions[active]);
            } else if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-muted-foreground"
        />
        <KeyCap>↵</KeyCap>
      </label>
      <div className="px-2 pt-2.5 pb-1 font-semibold text-[11px] text-muted-foreground">
        {selected > 0 ? `Для выделения · ${selected} ${plural(selected)}` : "Для всей страницы"}
      </div>
      {suggestions.map((text, index) => (
        <button
          key={text}
          type="button"
          // Keeps the field focused (its blur closes the bar).
          onMouseDown={(event) => event.preventDefault()}
          onMouseEnter={() => setActive(index)}
          onClick={() => ask(text)}
          className={cn(
            "flex h-7.5 items-center gap-2 rounded-md px-2 text-left",
            index === active && !query.trim() && "bg-accent",
          )}
        >
          <Icon icon={IconMessageQuestion} className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{text}</span>
        </button>
      ))}
      <div className="mt-1.5 border-t px-2 pt-2 pb-1 text-[11px] text-muted-foreground">
        ↵ спросить агента · Esc закрыть
      </div>
    </div>
  );
}
