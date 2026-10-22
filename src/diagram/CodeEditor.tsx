import { cn } from "cn";
import { type ReactNode, useRef } from "react";
import type { DiagramFormat } from "./detect";

// Token classes (the design's colours): keywords and arrows in the primary
// colour, brackets muted, labels deep blue, comments muted.
type CodeFormat = Exclude<DiagramFormat, "drawio"> | "markdown" | "ddl";

const RULES: Record<CodeFormat, [RegExp, string][]> = {
  ddl: [
    [/--.*$/, "text-muted-foreground italic"],
    [
      /\b(CREATE|ALTER|TABLE|ADD|PRIMARY|KEY|FOREIGN|REFERENCES|UNIQUE|NOT|NULL|CONSTRAINT|DEFAULT)\b/i,
      "font-medium text-primary",
    ],
    [/"(?:[^"]|"")*"|'[^']*'/, "text-[#1e3a6e]"],
    [/[(),;]/, "text-muted-foreground"],
  ],
  markdown: [
    [/^\s*#.*$/, "font-semibold text-foreground"],
    [/^\s*(?:[-*+•]|\d+[.)])\s/, "font-medium text-primary"],
    [/\[[ xX]\]/, "text-[#2f8f5b]"],
  ],
  mermaid: [
    [/%%.*$/, "text-muted-foreground italic"],
    [
      /\b(flowchart|graph|subgraph|end|classDef|class|style|direction|linkStyle|sequenceDiagram|participant|actor|as|autonumber|Note|over|alt|else|opt|loop|par|and)\b|\b(TB|TD|BT|LR|RL)\b/,
      "font-medium text-primary",
    ],
    [/-+>>|-+\)|<?(?:--|==|-\.)[-=.]*[>ox]?|\|[^|]*\|/, "font-medium text-primary"],
    [/\[\(|\)\]|\(\(|\)\)|\{\{|\}\}|\(\[|\]\)|\[\[|\]\]|[[\](){}]/, "text-muted-foreground"],
    [/"[^"]*"/, "text-[#1e3a6e]"],
  ],
  plantuml: [
    [/^\s*'.*$/, "text-muted-foreground italic"],
    [
      /@startuml|@enduml|\b(node|database|component|actor|person|cloud|queue|rectangle|package|frame|folder|storage|interface|usecase|artifact|file|as|left to right direction)\b/,
      "font-medium text-primary",
    ],
    [
      /[<*o]?(?:-+|\.+)(?:\[[^\]]*\]|left|right|up|down)?(?:-+|\.+)?[>*o]?(?=\s)/,
      "font-medium text-primary",
    ],
    [/"[^"]*"|\[[^\]]*\]|:\s.*$/, "text-[#1e3a6e]"],
  ],
};

function highlight(line: string, format: CodeFormat): ReactNode[] {
  const rules = RULES[format];
  const out: ReactNode[] = [];
  let rest = line;
  let key = 0;
  while (rest.length > 0) {
    let best: { index: number; length: number; cls: string } | null = null;
    for (const [re, cls] of rules) {
      const m = new RegExp(re.source, re.flags.replace("g", "")).exec(rest);
      if (m && m[0].length > 0 && (!best || m.index < best.index)) {
        best = { index: m.index, length: m[0].length, cls };
      }
    }
    if (!best) {
      out.push(rest);
      break;
    }
    if (best.index > 0) out.push(rest.slice(0, best.index));
    out.push(
      <span key={key++} className={best.cls}>
        {rest.slice(best.index, best.index + best.length)}
      </span>,
    );
    rest = rest.slice(best.index + best.length);
  }
  return out;
}

// A code field with line numbers and highlighting: a transparent textarea
// over the coloured text, scrolled together.
export function CodeEditor({
  value,
  onChange,
  format,
  errorLines,
  activeLine,
  onCaretLine,
}: {
  value: string;
  onChange(value: string): void;
  format: CodeFormat;
  errorLines: ReadonlySet<number>;
  // A line to tint (what is picked on the canvas), and where the caret goes.
  activeLine?: number;
  onCaretLine?(line: number): void;
}) {
  const caret = (area: HTMLTextAreaElement) =>
    onCaretLine?.(area.value.slice(0, area.selectionStart).split("\n").length);
  const shown = useRef<HTMLDivElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const lines = value.split("\n");
  return (
    <div className="flex min-h-0 flex-1 overflow-hidden rounded-[10px] border border-input bg-background font-mono text-[12.5px] leading-[22px] inset-shadow-field focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
      <div
        ref={gutter}
        aria-hidden
        className="w-9 shrink-0 overflow-hidden border-r bg-muted py-2.5 text-right text-muted-foreground"
      >
        {lines.map((_, i) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: line numbers
            key={i}
            className={cn(
              "pr-2",
              errorLines.has(i + 1) && "bg-destructive/12 font-medium text-destructive",
            )}
          >
            {i + 1}
          </div>
        ))}
      </div>
      <div className="relative min-w-0 flex-1">
        <div
          ref={shown}
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre py-2.5"
        >
          {lines.map((line, i) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: lines
              key={i}
              className={cn(
                "px-3",
                activeLine === i + 1 && "bg-primary/10",
                errorLines.has(i + 1) &&
                  "bg-destructive/8 underline decoration-destructive decoration-wavy",
              )}
            >
              {line ? highlight(line, format) : " "}
            </div>
          ))}
        </div>
        <textarea
          aria-label="Код диаграммы"
          value={value}
          spellCheck={false}
          wrap="off"
          onChange={(event) => onChange(event.target.value)}
          onClick={(event) => caret(event.currentTarget)}
          onKeyUp={(event) => caret(event.currentTarget)}
          onScroll={(event) => {
            const { scrollTop, scrollLeft } = event.currentTarget;
            if (shown.current) {
              shown.current.scrollTop = scrollTop;
              shown.current.scrollLeft = scrollLeft;
            }
            if (gutter.current) gutter.current.scrollTop = scrollTop;
          }}
          className="absolute inset-0 size-full resize-none overflow-auto whitespace-pre bg-transparent px-3 py-2.5 text-transparent caret-foreground outline-none selection:bg-ring/25"
        />
      </div>
    </div>
  );
}
