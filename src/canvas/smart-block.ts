// The smart block (pure): while the name of a block just made is typed, the
// catalog blocks it may stand for are listed under it — the confident match
// first (`catalogMatch`), then what the search finds —, and «просто текст».
// ↑↓ move the highlight, Tab gives the block the highlighted one's form,
// style, name and icon; choosing nothing is fine (Enter, Esc).
import {
  type CatalogBlock,
  type CatalogMatch,
  catalogMatch,
  foldText,
  searchCatalog,
} from "./catalog";

// At most this many catalog blocks, from this many letters or digits typed.
export const SMART_OPTIONS = 2;
export const SMART_MIN = 2;

export function smartOptions(text: string): CatalogMatch[] {
  const typed = text.trim();
  if (/\n/.test(typed) || typed.replace(/[^\p{L}\p{N}]/gu, "").length < SMART_MIN) return [];
  const found = searchCatalog(typed, SMART_OPTIONS + 4);
  const best = catalogMatch(typed);
  const first = best
    ? (found.find((match) => match.block === best) ?? {
        block: best,
        marks: typedMarks(best, typed),
      })
    : null;
  return [...(first ? [first] : []), ...found.filter((match) => match.block !== best)].slice(
    0,
    SMART_OPTIONS,
  );
}

// Where the typed words are in the block's name, when they are.
function typedMarks(block: CatalogBlock, typed: string): [number, number][] {
  const at = foldText(block.name).indexOf(foldText(typed));
  return at >= 0 ? [[at, at + foldText(typed).length]] : [];
}

// Under an option's name: what it is and what it brings («база данных ·
// иконка и стиль»).
export function smartSubtitle(block: CatalogBlock): string {
  const brings =
    block.icon && block.preset
      ? "иконка и стиль"
      : block.icon
        ? "иконка"
        : block.preset
          ? "стиль"
          : "форма";
  const what = block.generic ? "форма блока" : (block.subtitle ?? block.group.toLowerCase());
  return block.generic ? (block.preset ? `${what} и стиль` : what) : `${what} · ${brings}`;
}

// A key while the list is up, over `options` catalog blocks and «просто
// текст» after them (the highlight is `active`): ↑↓ move it round; Tab
// applies the highlighted block (on «просто текст» it just closes the list);
// anything else is the field's (null).
export type SmartKey = { active: number } | { apply: number } | { plain: true } | null;

export function smartKey(key: string, active: number, options: number): SmartKey {
  const rows = options + 1;
  if (key === "ArrowDown") return { active: (active + 1) % rows };
  if (key === "ArrowUp") return { active: (active - 1 + rows) % rows };
  if (key === "Tab") return active < options ? { apply: active } : { plain: true };
  return null;
}

export type SmartProjectOption =
  | ({ kind: "block" } & CatalogMatch)
  | { kind: "component"; component: { id: string; name: string }; marks: [number, number][] };

// Reusable project components precede generic catalog matches. The list
// keeps both actions explicit: Enter creates an instance, Tab chooses a form.
export function smartProjectOptions(
  text: string,
  components: readonly { id: string; name: string }[],
): SmartProjectOption[] {
  const typed = text.trim(),
    query = foldText(typed);
  if (/\n/.test(typed) || typed.replace(/[^\p{L}\p{N}]/gu, "").length < SMART_MIN) return [];
  const matches = components
    .flatMap((component) => {
      const at = foldText(component.name).indexOf(query);
      return at < 0
        ? []
        : [
            {
              kind: "component" as const,
              component,
              marks: [[at, at + query.length]] as [number, number][],
            },
          ];
    })
    .sort(
      (a, b) =>
        Number(foldText(b.component.name) === query) - Number(foldText(a.component.name) === query),
    )
    .slice(0, SMART_OPTIONS);
  return [
    ...matches,
    ...smartOptions(text).map((option) => ({ kind: "block" as const, ...option })),
  ];
}

export function smartProjectKey(
  key: string,
  active: number,
  options: readonly SmartProjectOption[],
): SmartKey {
  if (key === "Enter") return options[active]?.kind === "component" ? { apply: active } : null;
  if (key === "Tab") {
    if (active === options.length) return { plain: true };
    const catalog =
      options[active]?.kind === "block"
        ? active
        : options.findIndex((option) => option.kind === "block");
    return catalog >= 0 ? { apply: catalog } : { plain: true };
  }
  return smartKey(key, active, options.length);
}
