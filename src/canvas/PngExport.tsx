import { IconAlertTriangle, IconDownload } from "@tabler/icons-react";
import { cn } from "cn";
import { useEffect, useState } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";
import {
  EXPORT_SCALES,
  type ExportOutput,
  type ExportScale,
  exportOutput,
  formatPixels,
} from "./export-size";
import type { Box } from "./geometry";

// «1× · 2× · 3×»: PNG export's scale (pixels per point of the diagram).
export function ScalePicker({
  value,
  onChange,
  className,
}: {
  value: ExportScale;
  onChange(scale: ExportScale): void;
  className?: string;
}) {
  return (
    <fieldset
      aria-label="Масштаб"
      className={cn(
        "m-0 flex h-8 min-w-0 gap-0.5 rounded-lg border-0 bg-muted p-0.5 text-[13px]",
        className,
      )}
    >
      {EXPORT_SCALES.map((scale) => (
        <button
          key={scale}
          type="button"
          aria-pressed={scale === value}
          onClick={() => onChange(scale)}
          className={cn(
            "flex min-w-10 flex-1 items-center justify-center rounded-md px-2 font-display tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
            scale === value
              ? "bg-card font-medium shadow-control"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {scale}×
        </button>
      ))}
    </fieldset>
  );
}

// «Уменьшено до 8192 px по длинной стороне».
export const reducedNote = (out: Pick<ExportOutput, "width" | "height">) =>
  `Уменьшено до ${Math.max(out.width, out.height)} px по длинной стороне`;

// The canvas' «PNG» popover: what is saved, at which scale, how big the
// picture comes out (and whether it had to be reduced), «Сохранить».
export function PngExportForm({
  what,
  measure,
  scale,
  onScale,
  onSave,
}: {
  // «Выделенное · 3 элемента», «Фрейм «PROD»», «Вся страница».
  what: string;
  // What is drawn (world px); null when there is nothing.
  measure(): Promise<Box | null>;
  scale: ExportScale;
  onScale(scale: ExportScale): void;
  onSave(): void;
}) {
  // undefined while measuring.
  const [bounds, setBounds] = useState<Box | null | undefined>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured once, when it opens
  useEffect(() => {
    let cancelled = false;
    void measure()
      .catch(() => null)
      .then((box) => {
        if (!cancelled) setBounds(box);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const out = bounds ? exportOutput(bounds, scale) : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <span className="font-semibold text-sm">Сохранить в PNG</span>
        <span className="truncate text-muted-foreground text-xs">{what}</span>
      </div>
      <div className="flex items-center gap-3">
        <span className="w-18 shrink-0 text-muted-foreground text-xs">Масштаб</span>
        <ScalePicker value={scale} onChange={onScale} className="flex-1" />
      </div>
      <div className="flex items-center gap-3">
        <span className="w-18 shrink-0 text-muted-foreground text-xs">Размер</span>
        <span className="font-mono text-xs" data-testid="png-size">
          {bounds === undefined ? <Spinner className="size-3.5" /> : out ? formatPixels(out) : "—"}
        </span>
      </div>
      {out?.reduced && (
        <p className="flex items-start gap-1.5 text-warning text-xs leading-snug">
          <Icon icon={IconAlertTriangle} className="mt-px size-3.5 shrink-0" />
          {reducedNote(out)}
        </p>
      )}
      {bounds === null && (
        <p className="text-muted-foreground text-xs">Нечего сохранять: здесь пусто.</p>
      )}
      <Button disabled={!out} onClick={onSave}>
        <Icon icon={IconDownload} data-icon="inline-start" />
        Сохранить
        <Kbd className="ml-auto bg-primary-foreground/15 text-primary-foreground">⇧⌘E</Kbd>
      </Button>
    </div>
  );
}
