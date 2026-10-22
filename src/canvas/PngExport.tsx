// PNG export's pieces shared by the export dialog (project/ExportDialog.tsx):
// the scale picker and the note on a picture made smaller.
import { cn } from "cn";
import { EXPORT_SCALES, type ExportOutput, type ExportScale } from "./export-size";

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
