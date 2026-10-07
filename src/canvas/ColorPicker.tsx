import { cn } from "cn";
import { useTheme } from "next-themes";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { colorToCss, normalizeHex, PALETTE } from "./style";

export function colorName(value: string): string {
  if (value === "auto") {
    return "Auto";
  }
  return PALETTE.find((swatch) => swatch.value === value)?.name ?? value.toUpperCase();
}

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
  const dark = useTheme().resolvedTheme === "dark";
  const css = value === "auto" && autoCss ? autoCss : colorToCss(value, dark);
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            className="w-full justify-start"
            aria-label={`${label}: ${colorName(value)}`}
            disabled={disabled}
          />
        }
      >
        <span className="size-4 shrink-0 rounded-sm border" style={{ background: css }} />
        <span className="truncate">{colorName(value)}</span>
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
            Auto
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
            aria-label="Custom color"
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
      aria-label="Hex color"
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
