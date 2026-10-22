// The number field with up/down buttons (StylePanel.tsx `Stepper`), pure.

export interface NumberLimits {
  min: number;
  max: number;
  // Decimals kept (1,3 ×).
  decimals?: number;
}

// A value rounded to the field's decimals and kept within its limits.
export function fitNumber(value: number, { min, max, decimals = 0 }: NumberLimits): number {
  const factor = 10 ** decimals;
  return Math.min(max, Math.max(min, Math.round(value * factor) / factor));
}

// What a typed draft commits: the number typed (0 too, «1,5» with a comma),
// fitted; an empty or unreadable draft keeps the previous value.
export function typedNumber(draft: string, previous: number, limits: NumberLimits): number {
  const text = draft.trim().replace(",", ".");
  const typed = text === "" ? Number.NaN : Number(text);
  return fitNumber(Number.isFinite(typed) ? typed : previous, limits);
}
