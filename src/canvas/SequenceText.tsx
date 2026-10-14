import { IconFileImport, IconX } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { CodeEditor } from "@/diagram/CodeEditor";
import type { TextError } from "./sequence-text";

// The scenario as Mermaid beside the diagram: an edit is read back at once
// (when it has no errors — they are marked on their lines), the caret's line
// picks its message on the canvas and the picked message tints its line.
export function SequenceText({
  title = "Текст · Mermaid",
  format = "mermaid",
  text,
  lines,
  picked,
  readOnly,
  onChange,
  onImport,
  onPick,
  onClose,
}: {
  text: string;
  lines: Readonly<Record<string, number>>;
  picked: string | null;
  readOnly: boolean;
  title?: string;
  format?: "mermaid" | "markdown";
  onChange(text: string): TextError[];
  // A PlantUML import (sequence diagrams only).
  onImport?(text: string): TextError[];
  onPick(id: string | null): void;
  onClose(): void;
}) {
  const [draft, setDraft] = useState(text);
  const [errors, setErrors] = useState<TextError[]>([]);
  const [importing, setImporting] = useState(false);
  const editing = useRef(false);
  // The diagram changed elsewhere (the canvas, the panel): show it, unless
  // the text is being typed with errors in it.
  useEffect(() => {
    if (!editing.current || errors.length === 0) setDraft(text);
  }, [text, errors.length]);
  const byLine = new Map(Object.entries(lines).map(([id, line]) => [line, id]));
  const active = picked ? lines[picked] : undefined;
  return (
    <div className="absolute top-3 left-3 z-10 flex h-[min(560px,calc(100%-96px))] w-[380px] flex-col gap-2 rounded-[14px] border bg-card p-3 shadow-float">
      <div className="flex items-center gap-2">
        <span className="font-semibold text-sm">{importing ? "Импорт PlantUML" : title}</span>
        <div className="ml-auto flex items-center gap-1">
          {!readOnly && onImport && (
            <Button
              variant={importing ? "secondary" : "ghost"}
              size="sm"
              onClick={() => {
                setImporting(!importing);
                setErrors([]);
                setDraft(importing ? text : "@startuml\n\n@enduml");
              }}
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
          setDraft(value);
          if (readOnly || importing) return;
          editing.current = true;
          setErrors(onChange(value));
        }}
      />
      {errors.length > 0 ? (
        <div className="rounded-lg bg-destructive/8 px-2.5 py-1.5 text-destructive text-xs">
          Строка {errors[0]?.line}: {errors[0]?.message}
          {errors.length > 1 && ` · ещё ${errors.length - 1}`}
        </div>
      ) : importing ? (
        <Button
          disabled={readOnly}
          onClick={() => {
            const found = onImport?.(draft) ?? [];
            setErrors(found);
            if (found.length === 0) {
              setImporting(false);
              editing.current = false;
            }
          }}
        >
          Заменить сценарий
        </Button>
      ) : (
        <span className="text-[11.5px] text-muted-foreground">
          {active ? `Синхронизировано · строка ${active}` : "Правка в тексте сразу меняет схему"}
        </span>
      )}
    </div>
  );
}
