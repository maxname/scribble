import { cn } from "cn";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { colorToCss, normalizeHex, PALETTE } from "./style";

// Names of the previous palette's colours, still used by existing diagrams.
const LEGACY_NAMES: Record<string, string> = {
  "#a1a1aa": "Серый",
  "#8fb0d9": "Синий",
  "#94c4a0": "Зелёный",
  "#e8b27d": "Оранжевый",
  "#dcc274": "Жёлтый",
  "#e39d9d": "Красный",
  "#b9a3d6": "Фиолетовый",
  "#f4f4f5": "Светло-серый",
  "#eaf2fd": "Голубой",
  "#edf7ef": "Светло-зелёный",
  "#fdf3e7": "Персиковый",
  "#fefae8": "Кремовый",
  "#fdeeee": "Розовый",
  "#f4eefb": "Лавандовый",
};

export function colorName(value: string): string {
  if (value === "auto") {
    return "Авто";
  }
  return (
    PALETTE.find((swatch) => swatch.value === value)?.name ??
    LEGACY_NAMES[value.toLowerCase()] ??
    value.toUpperCase()
  );
}

const isCustom = (value: string) =>
  value.startsWith("#") && colorName(value) === value.toUpperCase();

// Palette swatches (shown as they look in the current theme) plus a custom
// color. With `autoCss`, an "Auto" choice (value "auto") is offered too; it
// previews as `autoCss`.
export function ColorPicker({
  label,
  value,
  autoCss,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  autoCss?: string;
  disabled?: boolean;
  onChange(value: string): void;
}) {
  // Print colours, as the canvas draws them in both themes.
  const dark = false;
  const css = value === "auto" && autoCss ? autoCss : colorToCss(value, dark);
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            className="w-full justify-start gap-1.75 border-input bg-background px-2 font-normal text-[13px] inset-shadow-field hover:bg-background aria-expanded:border-ring aria-expanded:bg-background dark:border-input dark:bg-background dark:hover:bg-background"
            aria-label={`${label}: ${colorName(value)}`}
            disabled={disabled}
          />
        }
      >
        <span
          className="size-4 shrink-0 rounded-[4px] border border-foreground/15"
          style={{ background: css }}
        />
        <span className={cn("truncate", isCustom(value) && "font-mono text-xs")}>
          {colorName(value)}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto">
        {autoCss && (
          <Button
            variant={value === "auto" ? "secondary" : "outline"}
            aria-pressed={value === "auto"}
            className="justify-start"
            onClick={() => onChange("auto")}
          >
            <span className="size-4 shrink-0 rounded-sm border" style={{ background: autoCss }} />
            Авто
          </Button>
        )}
        <fieldset aria-label={label} className="m-0 grid grid-cols-8 gap-1 border-0 p-0">
          {PALETTE.map((swatch) => (
            <button
              key={swatch.value}
              type="button"
              aria-label={swatch.name}
              aria-pressed={swatch.value === value}
              onClick={() => onChange(swatch.value)}
              className={cn(
                "size-6 rounded-md border outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                swatch.value === value && "ring-2 ring-ring ring-offset-1 ring-offset-popover",
              )}
              style={{ background: colorToCss(swatch.value, dark) }}
            />
          ))}
        </fieldset>
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label="Свой цвет"
            value={css}
            onChange={(event) => onChange(event.target.value)}
            className="h-8 w-10 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5"
          />
          <HexInput key={css} initial={css} onCommit={onChange} />
        </div>
      </PopoverContent>
    </Popover>
  );
}

function HexInput({ initial, onCommit }: { initial: string; onCommit(value: string): void }) {
  const [draft, setDraft] = useState(initial.toUpperCase());
  const hex = normalizeHex(draft);
  const commit = () => {
    if (hex && hex !== initial) {
      onCommit(hex);
    } else {
      setDraft(initial.toUpperCase());
    }
  };
  return (
    <Input
      aria-label="Цвет в HEX"
      aria-invalid={hex === null}
      value={draft}
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          commit();
        }
      }}
      className="font-mono uppercase"
    />
  );
}
