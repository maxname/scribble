import type { TextError } from "./sequence-text";

// The text beside a diagram (SequenceText.tsx) as pure state: the draft, the
// errors marked in it and whether it is a PlantUML import.
export interface TextPanel {
  draft: string;
  errors: readonly TextError[];
  importing: boolean;
}

// A typed change. The diagram's own text is read back at once (`read`; null
// when it cannot change — read-only); an import draft is only checked by
// «Заменить сценарий», so typing drops what the last attempt found.
export function typeText(
  panel: TextPanel,
  draft: string,
  read: ((text: string) => TextError[]) | null,
): TextPanel {
  if (panel.importing) return { ...panel, draft, errors: [] };
  return { ...panel, draft, errors: read ? read(draft) : panel.errors };
}

// Whether the diagram's text (changed on the canvas or in the panel)
// replaces the draft: not over an import being typed, nor over typed text
// with errors in it.
export function followsDiagram(importing: boolean, errorCount: number, typing: boolean): boolean {
  return !importing && (!typing || errorCount === 0);
}

// The line under the text: the first error («Строка 3: … · ещё 2») and, in an
// import, the button that replaces the scenario — kept beside an error, so a
// fixed draft can be tried again.
export function textFooter(panel: TextPanel): { error: string | null; replace: boolean } {
  const [first] = panel.errors;
  const more = panel.errors.length - 1;
  return {
    error: first
      ? `Строка ${first.line}: ${first.message}${more > 0 ? ` · ещё ${more}` : ""}`
      : null,
    replace: panel.importing,
  };
}
