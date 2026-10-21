import { Autocomplete } from "@base-ui/react/autocomplete";
import { IconSelector } from "@tabler/icons-react";
import { type CSSProperties, type KeyboardEvent, type Ref, useState } from "react";
import { cn } from "@/lib/utils";
import { matchingOptions } from "./er-diagram";

// A field that takes any words and offers a short list beside them (Base UI
// Autocomplete): a column's type («numeric(14,2) ⌄», the design's 2.9), a
// table's schema. The list shows everything while the words are one of its
// items (or empty), else the items holding them; ⇕ opens it whole.
export function ComboField({
  value,
  items,
  label,
  onValueChange,
  onKeyDown,
  onBlur,
  inputRef,
  className,
  inputClassName,
  inputStyle,
  style,
  disabled,
  placeholder,
}: {
  value: string;
  items: readonly string[];
  // The field's accessible name.
  label: string;
  // `picked`: chosen from the list (else typed).
  onValueChange(value: string, picked: boolean): void;
  // Keys the list does not take (it takes ↑↓, and Enter and Esc while open).
  onKeyDown?(event: KeyboardEvent<HTMLInputElement>): void;
  // The field left (not for its own list).
  onBlur?(): void;
  inputRef?: Ref<HTMLInputElement>;
  className?: string;
  inputClassName?: string;
  inputStyle?: CSSProperties;
  // The field's own (its width).
  style?: CSSProperties;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  // An item of the open list is highlighted (↑↓ or the pointer): Enter
  // picks it, else Enter is the field's.
  const [highlighted, setHighlighted] = useState(false);
  const shown = matchingOptions(items, value);
  return (
    <Autocomplete.Root
      items={items as string[]}
      filteredItems={shown}
      value={value}
      open={open}
      onOpenChange={setOpen}
      onItemHighlighted={(item) => setHighlighted(item !== undefined)}
      onValueChange={(next, details) => onValueChange(next, details.reason === "item-press")}
      disabled={disabled}
    >
      <Autocomplete.InputGroup
        className={cn("relative flex min-w-0 items-center", className)}
        style={style}
      >
        <Autocomplete.Input
          ref={inputRef}
          aria-label={label}
          placeholder={placeholder}
          className={cn("min-w-0 flex-1 outline-none", inputClassName)}
          style={inputStyle}
          onBlur={(event) => {
            if ((event.relatedTarget as Element | null)?.closest("[data-combo-popup]")) return;
            onBlur?.();
          }}
          onKeyDown={(event) => {
            // The list's own keys: Esc closes it, Enter picks the
            // highlighted item.
            if (open && event.key === "Escape") return;
            if (open && highlighted && event.key === "Enter") return;
            onKeyDown?.(event);
          }}
        />
        <Autocomplete.Trigger
          // Tab goes on past the field (↓ opens the list from the keyboard).
          tabIndex={-1}
          aria-label={`${label}: варианты`}
          className="flex h-full flex-none items-center px-1 text-muted-foreground outline-none hover:text-foreground"
        >
          <IconSelector className="size-3" />
        </Autocomplete.Trigger>
      </Autocomplete.InputGroup>
      <Autocomplete.Portal>
        <Autocomplete.Positioner className="isolate z-50 outline-none" sideOffset={4} align="start">
          <Autocomplete.Popup
            data-combo-popup=""
            className="max-h-(--available-height) min-w-(--anchor-width) overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-float ring-1 ring-border"
          >
            <Autocomplete.List>
              {(item: string) => (
                <Autocomplete.Item
                  key={item}
                  value={item}
                  className="flex min-h-7 cursor-default items-center rounded-sm px-2 font-mono text-[12px] outline-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                >
                  {item}
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  );
}
