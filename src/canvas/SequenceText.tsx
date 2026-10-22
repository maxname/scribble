import { IconFileImport, IconX } from "@tabler/icons-react";
import { cn } from "cn";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { CodeEditor } from "@/diagram/CodeEditor";
import type { TextError } from "./sequence-text";
import { followsDiagram, type TextPanel, textFooter, typeText } from "./text-panel";

// The scenario as Mermaid beside the diagram: an edit is read back at once
// (when it has no errors — they are marked on their lines), the caret's line
// picks its message on the canvas and the picked message tints its line.
export function SequenceText({
  title = "Текст · Mermaid",
  format = "mermaid",
  below = false,
  text,
  lines,
  picked,
  notice = null,
  readOnly,
  onChange,
  onImport,
  onPick,
  onClose,
}: {
  text: string;
  lines: Readonly<Record<string, number>>;
  picked: string | null;
  // What the last text read lost (a data model's limits), told under it.
  notice?: string | null;
  readOnly: boolean;
  title?: string;
  format?: "mermaid" | "markdown" | "ddl";
  // Under the breadcrumbs of a diagram being edited (both sit top-left).
  below?: boolean;
  onChange(text: string): TextError[];
  // A PlantUML import (sequence diagrams only).
  onImport?(text: string): TextError[];
  onPick(id: string | null): void;
  onClose(): void;
}) {
  const [panel, setPanel] = useState<TextPanel>({ draft: text, errors: [], importing: false });
  const { draft, errors, importing } = panel;
  const editing = useRef(false);
  // The diagram changed elsewhere (the canvas, the panel): show it, unless
  // the text is being typed with errors in it or an import is being typed.
  useEffect(() => {
    if (followsDiagram(importing, errors.length, editing.current)) {
      setPanel((current) => ({ ...current, draft: text }));
    }
  }, [text, errors.length, importing]);
  const footer = textFooter(panel);
  const byLine = new Map(Object.entries(lines).map(([id, line]) => [line, id]));
  const active = picked ? lines[picked] : undefined;
  return (
    <section
      aria-label={importing ? "Импорт PlantUML" : title}
      className={cn(
        "absolute left-3 z-30 flex w-[380px] max-w-[calc(100%-24px)] flex-col gap-2 rounded-[14px] border bg-card p-3 shadow-float",
        below ? "top-14 h-[min(560px,calc(100%-140px))]" : "top-3 h-[min(560px,calc(100%-96px))]",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-sm">{importing ? "Импорт PlantUML" : title}</span>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {!readOnly && onImport && (
            <Button
              variant={importing ? "secondary" : "ghost"}
              size="sm"
              onClick={() =>
                setPanel({
                  draft: importing ? text : "@startuml\n\n@enduml",
                  errors: [],
                  importing: !importing,
                })
              }
            >
              <Icon icon={IconFileImport} data-icon="inline-start" />
              PlantUML
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" aria-label="Скрыть текст" onClick={onClose}>
            <Icon icon={IconX} />
          </Button>
        </div>
      </div>
      <CodeEditor
        value={draft}
        format={importing ? "plantuml" : format}
        errorLines={new Set(errors.map((error) => error.line))}
        activeLine={importing ? undefined : active}
        onCaretLine={(line) => !importing && onPick(byLine.get(line) ?? null)}
        onChange={(value) => {
          if (!readOnly && !importing) editing.current = true;
          setPanel(typeText(panel, value, readOnly ? null : onChange));
        }}
      />
      {footer.error && (
        <div className="rounded-lg bg-destructive/8 px-2.5 py-1.5 text-destructive text-xs">
          {footer.error}
        </div>
      )}
      {footer.replace ? (
        <Button
          disabled={readOnly}
          onClick={() => {
            const found = onImport?.(draft) ?? [];
            if (found.length > 0) {
              setPanel({ ...panel, errors: found });
              return;
            }
            editing.current = false;
            setPanel({ draft: text, errors: [], importing: false });
          }}
        >
          Заменить сценарий
        </Button>
      ) : (
        !footer.error &&
        (notice ? (
          <span role="status" className="text-[11.5px] text-warning">
            {notice}
          </span>
        ) : (
          <span className="text-[11.5px] text-muted-foreground">
            {active ? `Синхронизировано · строка ${active}` : "Правка в тексте сразу меняет схему"}
          </span>
        ))
      )}
    </section>
  );
}
