// The smart block (pure): while the name of a block just made is typed, the
// project's components whose name it matches (spec 3.2) and the catalog
// blocks it may stand for are listed under it — components first, then the
// confident catalog match (`catalogMatch`), then what the search finds —,
// and «просто текст». ↑↓ move the highlight; Enter (or Tab) on a component
// makes the block its instance, Tab on a catalog block gives the block its
// form, style, name and icon; choosing nothing is fine (Enter, Esc).
import {
  type CatalogBlock,
  type CatalogMatch,
  catalogMatch,
  foldText,
  searchCatalog,
} from "./catalog";
import { matchComponents, type ProjectComponent } from "./components";

// At most this many catalog blocks, from this many letters or digits typed.
export const SMART_OPTIONS = 2;
export const SMART_MIN = 2;

// Whether enough of a one-line name is typed for the list.
function typedEnough(typed: string): boolean {
  return !/\n/.test(typed) && typed.replace(/[^\p{L}\p{N}]/gu, "").length >= SMART_MIN;
}

export function smartOptions(text: string): CatalogMatch[] {
  const typed = text.trim();
  if (!typedEnough(typed)) return [];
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

// At most this many of the project's components, before the catalog blocks.
export const SMART_COMPONENTS = 2;

export type SmartOption =
  | ({ kind: "block" } & CatalogMatch)
  | { kind: "component"; component: ProjectComponent; marks: [number, number][] };

// What the list shows for the typed name: matching components, then the
// catalog blocks (`smartOptions`).
export function smartChoices(text: string, components: Iterable<ProjectComponent>): SmartOption[] {
  if (!typedEnough(text.trim())) return [];
  return [
    ...matchComponents(text, components, SMART_COMPONENTS).map(
      (match): SmartOption => ({ kind: "component", ...match }),
    ),
    ...smartOptions(text).map((match): SmartOption => ({ kind: "block", ...match })),
  ];
}

// `smartKey` over `smartChoices`: Enter on a component applies it (the block
// becomes its instance); on anything else it is the field's.
export function smartChoiceKey(
  key: string,
  active: number,
  options: readonly SmartOption[],
): SmartKey {
  if (key === "Enter") return options[active]?.kind === "component" ? { apply: active } : null;
  return smartKey(key, active, options.length);
}
