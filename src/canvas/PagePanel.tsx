import { IconDownload, IconFileText, IconFrame } from "@tabler/icons-react";
import { cn } from "cn";
import { type ReactNode, useState } from "react";
import type { Project } from "@/api/types";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { plural } from "@/lib/plural";
import { ExportDialog } from "@/project/ExportDialog";
import { type CanvasBackground, useCanvasPrefs } from "./canvas-prefs";
import { formatShort, type Orientation, type SheetFormat } from "./frames";
import { GRID } from "./geometry";
import { Section, Segmented, SwitchRow } from "./StylePanel";

// A top-level frame of the page, as the panel lists it.
export interface PagePanelFrame {
  id: string;
  name: string;
  format: SheetFormat;
  orientation: Orientation;
}

const BACKGROUND_ITEMS: { value: CanvasBackground; label: string }[] = [
  { value: "dots", label: "Точки" },
  { value: "grid", label: "Сетка" },
  { value: "none", label: "Нет" },
];

// The right-hand panel with nothing selected (the design's 1.1): the page
// itself — «Холст» (the background behind the sheets, snapping to the grid,
// smart guides: personal, in this browser — canvas-prefs.ts), «Фреймы · N»
// (a row selects the frame and brings it into view) and «Экспорт» (the
// project's export dialog).
export function PagePanel({
  pageName,
  pageId,
  project,
  frames,
  onSelectFrame,
  header,
  className,
}: {
  pageName: string;
  pageId: string;
  project: Project | undefined;
  frames: readonly PagePanelFrame[];
  onSelectFrame(id: string): void;
  header?: ReactNode;
  className?: string;
}) {
  const prefs = useCanvasPrefs();
  const [exporting, setExporting] = useState(false);
  const count = frames.length;
  return (
    <aside
      aria-label="Свойства"
      className={cn(
        "flex h-full w-62 shrink-0 flex-col border-sidebar-border border-l bg-sidebar",
        className,
      )}
    >
      {header}
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex items-center gap-2.5 p-3">
          <div className="flex size-8 flex-none items-center justify-center rounded-lg border bg-card text-primary">
            <Icon icon={IconFileText} className="size-4" />
          </div>
          <div className="flex min-w-0 flex-col">
            <h2 className="truncate font-semibold text-sm leading-tight" title={pageName}>
              {pageName}
            </h2>
            <span className="truncate text-muted-foreground text-xs">
              Страница · {count} {plural(count, ["фрейм", "фрейма", "фреймов"])}
            </span>
          </div>
        </div>

        <Section title="Холст">
          <span className="text-muted-foreground text-xs">Фон</span>
          <Segmented
            label="Фон холста"
            value={[prefs.background]}
            disabled={false}
            onChange={([next]) => next && prefs.set({ background: next as CanvasBackground })}
            items={BACKGROUND_ITEMS.map((item) => ({
              value: item.value,
              label: item.label,
              content: <span className="text-xs">{item.label}</span>,
            }))}
          />
          <SwitchRow
            label="Привязка к сетке"
            hint={`шаг ${GRID} px`}
            checked={prefs.snap}
            disabled={false}
            onChange={(snap) => prefs.set({ snap })}
          />
          <SwitchRow
            label="Направляющие"
            hint="при перетаскивании"
            checked={prefs.guides}
            disabled={false}
            onChange={(guides) => prefs.set({ guides })}
          />
        </Section>

        <Section title="Фреймы" aside={String(count)}>
          {count === 0 ? (
            <span className="text-[12px] text-muted-foreground">
              Нарисуйте фрейм — инструмент «Фрейм» · F
            </span>
          ) : (
            <ul aria-label="Фреймы страницы" className="-mx-1 flex flex-col gap-2">
              {frames.map((frame) => (
                <li key={frame.id}>
                  <button
                    type="button"
                    onClick={() => onSelectFrame(frame.id)}
                    className="flex h-7 w-full items-center gap-2 rounded-md px-1 text-left text-[13px] outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <Icon icon={IconFrame} className="size-3.5 flex-none text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate" title={frame.name}>
                      {frame.name}
                    </span>
                    <span className="flex-none font-mono text-[11px] text-muted-foreground">
                      {formatShort(frame.format)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Экспорт">
          <Button
            variant="outline"
            className="w-full justify-start"
            disabled={!project}
            onClick={() => setExporting(true)}
          >
            <Icon icon={IconDownload} data-icon="inline-start" />
            PNG или файл проекта
          </Button>
        </Section>
      </ScrollArea>
      {project && (
        <ExportDialog
          project={project}
          pageId={pageId}
          open={exporting}
          onOpenChange={setExporting}
        />
      )}
    </aside>
  );
}
