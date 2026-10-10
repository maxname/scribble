import { IconSitemap } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { toastError } from "@/lib/notify";
import { DIAGRAM_STYLE } from "./DiagramImportDialog";
import { type DiagramFormat, FORMAT_NAMES, parseDiagram } from "./detect";
import { useDiagramInsert } from "./insert";
import { diagramSummary } from "./model";
import { diagramToNodes } from "./to-nodes";

// Shown when diagram code is pasted on the canvas: put it in as a diagram (a
// new frame on the page) or as plain text. Goes away by itself after a while.
export function DiagramPasteBar({
  projectId,
  text,
  format,
  onText,
  onClose,
}: {
  projectId: string;
  text: string;
  format: DiagramFormat;
  onText(): void;
  onClose(): void;
}) {
  const insert = useDiagramInsert(projectId);
  const [busy, setBusy] = useState(false);
  const diagram = useMemo(() => parseDiagram(format, text), [format, text]);
  const usable = !!diagram && diagram.errors.length === 0 && diagram.nodes.length > 0;
  // The latest onClose (the canvas re-renders often; the timer must not restart).
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (busy) return;
    const timer = setTimeout(() => close.current(), 15_000);
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close.current();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [busy]);

  const asDiagram = async () => {
    if (!diagram) return;
    setBusy(true);
    try {
      const { ids: icons } = await insert.uploadImages([diagram]);
      insert.onPage(
        diagramToNodes(diagram, {
          direction: diagram.direction,
          colors: "source",
          style: DIAGRAM_STYLE,
          frame: FORMAT_NAMES[format],
          icons,
        }),
      );
      onClose();
    } catch (error) {
      toastError(error, "Не удалось вставить схему");
      setBusy(false);
    }
  };

  return (
    <div
      role="status"
      className="absolute bottom-18 left-1/2 z-20 flex w-119 max-w-[calc(100%-32px)] -translate-x-1/2 items-center gap-3 rounded-xl border bg-popover py-2.5 pr-2.5 pl-3.5 text-[13px] text-popover-foreground shadow-float"
    >
      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
        <Icon icon={IconSitemap} className="size-4" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-px">
        <span className="font-semibold">В буфере код {FORMAT_NAMES[format]}</span>
        <span className="truncate text-muted-foreground text-xs">
          {usable && diagram
            ? diagramSummary(diagram)
            : (diagram?.errors[0]?.message ?? "Схему не удалось разобрать")}
        </span>
      </div>
      <Button variant="ghost" disabled={busy} onClick={onText}>
        Как текст
      </Button>
      <Button disabled={!usable || busy} onClick={() => void asDiagram()}>
        {busy && <Spinner data-icon="inline-start" />}
        Вставить схемой
      </Button>
    </div>
  );
}
