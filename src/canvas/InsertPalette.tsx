// The «+ Вставить» palette (opened by its toolbar button, «/» on «Всё» and
// ⇧A on «Блоки»): a search over everything and its sections — Всё, Блоки,
// Диаграммы, Компоненты, Иконки (Tab / ⇧Tab), as the design's 1.2–1.5 draw
// them. The first item is highlighted, ↑↓ move, Enter or a click puts it in
// (the page does: `onChoose`), a tile or row can be dragged onto the canvas
// instead.
import { IconSearch } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import {
  type DragEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAssets } from "@/api/queries";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/ui/spinner";
import { hasCyrillic, iconifyEnabled, searchIcons } from "./iconify";
import {
  chipSubtitle,
  choosable,
  chooseOrder,
  cycleTab,
  describeItem,
  diagramInfo,
  emptyActions,
  INSERT_DRAG_TYPE,
  itemKey,
  moveActive,
  PALETTE_TABS,
  type PaletteDiagram,
  type PaletteItem,
  type PaletteRow,
  type PaletteSection,
  type PaletteTab,
  recentItems,
  searchPalette,
  tabSections,
} from "./palette";
import { ItemBadge, Marked, SectionTitle } from "./palette-ui";
import { useProjectComponents } from "./use-components";
import { usePaletteTemplates } from "./use-templates";

// Iconify is asked a moment after the last key.
const ICONIFY_DELAY = 250;
// Iconify's icons asked for (the palette lists a few of them).
const ICONIFY_ASKED = 12;
// Words to try in Iconify (English names).
const ICONIFY_WORDS = ["postgres", "kafka", "kubernetes", "nginx", "redis", "server"];

// A bordered card or row (the design's): the input's tone with a hairline;
// highlighted — by the keyboard or the pointer — with the accent.
const BORDERED =
  "min-w-0 rounded-lg border bg-background text-left outline-none transition-colors hover:bg-accent data-[active]:bg-accent";

export interface InsertPaletteProps {
  projectId: string;
  // The section it opens on.
  tab: PaletteTab;
  // The agent is on (its rows are offered).
  agent: boolean;
  // Recent inserts' keys (palette.ts `pushRecent`), newest first.
  recent: readonly string[];
  onChoose(item: PaletteItem): void;
  // The search field (the popover focuses it when it opens).
  searchRef?: RefObject<HTMLInputElement | null>;
}

export function InsertPalette({
  projectId,
  tab: initial,
  agent,
  recent,
  onChoose,
  searchRef,
}: InsertPaletteProps) {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<PaletteTab>(initial);
  const [active, setActive] = useState(0);
  const ownSearch = useRef<HTMLInputElement>(null);
  const search = searchRef ?? ownSearch;
  const list = useRef<HTMLDivElement>(null);
  // The highlight moved by a key: its item is scrolled into view.
  const keyed = useRef(false);
  const assets = useAssets(projectId).data ?? [];
  // The project's components that have a master to put in.
  const components = useProjectComponents(projectId).palette;
  // The project's diagrams, put in as copies.
  const templates = usePaletteTemplates(projectId);

  // Opened again on another section («/» while open on «Блоки»…).
  useEffect(() => {
    setTab(initial);
    setActive(0);
  }, [initial]);

  // Iconify's icons for the query (English names only).
  const typed = query.trim().toLowerCase();
  const [asked, setAsked] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setAsked(typed), ICONIFY_DELAY);
    return () => clearTimeout(timer);
  }, [typed]);
  const iconifyOn = iconifyEnabled() && (tab === "all" || tab === "icons");
  const asksIconify = iconifyOn && typed.length >= 2 && !hasCyrillic(typed);
  const iconify = useQuery({
    queryKey: ["iconify", asked],
    queryFn: ({ signal }) => searchIcons(asked, signal),
    enabled: asksIconify && asked === typed,
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1,
  });
  const found = asksIconify && asked === typed ? iconify.data : undefined;
  const iconifyPending = asksIconify && (asked !== typed || (iconify.isFetching && !iconify.data));

  const searching = typed !== "";
  const groups = useMemo(
    () =>
      searching
        ? searchPalette(
            query,
            {
              components,
              assets,
              templates,
              iconify: (found?.icons ?? []).slice(0, ICONIFY_ASKED),
              sets: Object.fromEntries(
                Object.entries(found?.sets ?? {}).map(([prefix, set]) => [prefix, set.name]),
              ),
            },
            tab,
          )
        : [],
    [searching, query, components, assets, templates, found, tab],
  );
  const rows = groups.flatMap((group) => group.rows);
  const empty = searching && rows.length === 0 && tab !== "components";
  const actions = empty ? emptyActions(query, agent) : [];
  const sections = searching
    ? []
    : tabSections(tab, {
        recent: recentItems(recent, assets, components),
        assets,
        components,
        templates,
        agent,
      });
  const order: PaletteItem[] = searching
    ? (empty ? actions : rows).map((row) => row.item)
    : chooseOrder(sections);
  const current = Math.min(active, Math.max(0, order.length - 1));
  // Where each choosable item is in `order` (by the item itself: a recent
  // block is listed again among the main ones).
  const index = new Map(order.map((item, i) => [item, i]));

  useLayoutEffect(() => {
    if (!keyed.current) return;
    keyed.current = false;
    list.current
      ?.querySelector(`[data-palette-index="${current}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [current]);

  // Focus stays in the search field (without scrolling the page); the
  // popover puts it there when it opens (`searchRef`).
  const refocus = () => search.current?.focus({ preventScroll: true });

  const pick = (next: PaletteTab) => {
    setTab(next);
    setActive(0);
  };
  const choose = (item: PaletteItem | undefined) => {
    if (item && choosable(item)) onChoose(item);
  };

  // What an item shows: a tile, a row…; its highlight, click and drag.
  const itemProps = (item: PaletteItem) => {
    const i = index.get(item) ?? -1;
    const draggable =
      item.kind === "component" ||
      item.kind === "block" ||
      item.kind === "diagram" ||
      item.kind === "icon" ||
      item.kind === "iconify" ||
      item.kind === "named";
    return {
      "data-palette-index": i,
      "data-active": (i >= 0 && i === current) || undefined,
      onMouseMove: () => i >= 0 && i !== current && setActive(i),
      onClick: () => choose(item),
      draggable,
      onDragStart: draggable
        ? (event: DragEvent) => {
            event.dataTransfer.setData(INSERT_DRAG_TYPE, itemKey(item));
            event.dataTransfer.effectAllowed = "copy";
          }
        : undefined,
    };
  };

  return (
    <div className="flex min-h-0 flex-col gap-3 text-[13px]">
      {/* Ringed once something is typed (the design: the empty field opens plain). */}
      <label
        className={cn(
          "flex h-9 flex-none items-center gap-2 rounded-lg border border-input bg-background px-2.5 inset-shadow-field",
          searching && "border-ring ring-3 ring-ring/18",
        )}
      >
        <Icon icon={IconSearch} className="size-[15px] flex-none text-muted-foreground" />
        <input
          ref={search}
          value={query}
          aria-label="Что вставить"
          placeholder="Блок, диаграмма, контейнер, компонент…"
          onChange={(event) => {
            const next = event.target.value;
            // Typing searches everything.
            if (!query.trim() && next.trim()) setTab("all");
            setQuery(next);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              keyed.current = true;
              setActive(moveActive(current, order.length, event.key === "ArrowDown" ? 1 : -1));
            } else if (event.key === "Enter") {
              event.preventDefault();
              choose(order[current]);
            } else if (event.key === "Tab") {
              event.preventDefault();
              pick(cycleTab(tab, event.shiftKey ? -1 : 1));
            }
          }}
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
        />
        <span className="flex-none font-medium font-mono text-[11px] text-muted-foreground">
          Esc
        </span>
      </label>

      <div
        role="tablist"
        aria-label="Разделы"
        className="flex flex-none gap-0.5 rounded-lg bg-muted p-0.5"
      >
        {PALETTE_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => {
              pick(item.id);
              refocus();
            }}
            className={cn(
              "h-[26px] min-w-0 flex-1 rounded-md px-1 text-[12px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              tab === item.id
                ? "bg-card font-medium text-foreground shadow-control"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {item.name}
          </button>
        ))}
      </div>

      <div
        ref={list}
        className="-mx-3 flex max-h-[min(56vh,460px)] min-h-24 flex-col gap-3 overflow-y-auto px-3"
      >
        {searching && !empty && (
          <Results groups={groups} projectId={projectId} itemProps={itemProps} />
        )}
        {empty && (
          <>
            <div className="flex flex-col items-center gap-1 px-2 pt-[18px] pb-1.5 text-center">
              <span className="break-words font-semibold text-[13.5px]">
                Ничего не нашлось по «{query.trim()}»
              </span>
              {iconifyPending ? (
                <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
                  <Spinner className="size-3" />
                  Ищу иконки в Iconify
                </span>
              ) : (
                <span className="text-muted-foreground text-xs">
                  Нет такого блока, компонента или иконки в каталоге и в проекте
                </span>
              )}
            </div>
            <RowGroup title="Можно так">
              {actions.map((row) => (
                <ResultRow
                  key={row.key}
                  row={row}
                  projectId={projectId}
                  props={itemProps(row.item)}
                />
              ))}
            </RowGroup>
          </>
        )}
        {tab === "components" && components.length === 0 && (
          <p className="py-2 text-muted-foreground">
            В проекте пока нет компонентов — выделите блок и сохраните его как компонент
          </p>
        )}
        {tab === "components" && components.length > 0 && searching && rows.length === 0 && (
          <p className="py-2 text-muted-foreground">Ничего не нашлось по «{query.trim()}»</p>
        )}
        {!searching &&
          sections.map((section) => (
            <Section
              key={section.id}
              section={section}
              projectId={projectId}
              itemProps={itemProps}
              onLink={() => {
                const link = section.link;
                if (link?.tab) {
                  pick(link.tab);
                  refocus();
                } else if (link?.item) {
                  choose(link.item);
                }
              }}
            />
          ))}
        {!searching && tab === "icons" && iconifyEnabled() && (
          <div className="flex flex-col gap-1.5">
            <SectionTitle>Iconify</SectionTitle>
            <div className="flex flex-wrap gap-1">
              {ICONIFY_WORDS.map((word) => (
                <button
                  key={word}
                  type="button"
                  onClick={() => {
                    setQuery(word);
                    setActive(0);
                    refocus();
                  }}
                  className="flex h-6 items-center rounded-full bg-muted px-2.5 text-[12px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {word}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="-mx-3 -mb-3 mt-0.5 flex flex-none items-center gap-3.5 whitespace-nowrap border-t px-3 py-[9px] text-[11.5px] text-muted-foreground">
        <span>↵ вставить</span>
        <span>↑↓ выбрать</span>
        <span>Tab — раздел</span>
        <span className="ml-auto truncate">Ctrl V текста Mermaid → диаграмма</span>
      </div>
    </div>
  );
}

type ItemProps = (item: PaletteItem) => Record<string, unknown> & {
  "data-palette-index": number;
};

// A group of 40 px rows under its title (search results, «Можно так»).
function RowGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of results, not form fields (a fieldset's min-content width would also stop the rows from truncating)
    <div role="group" aria-label={title} className="flex flex-col gap-0.5">
      <div className="px-2">
        <SectionTitle>{title}</SectionTitle>
      </div>
      {children}
    </div>
  );
}

function Results({
  groups,
  projectId,
  itemProps,
}: {
  groups: ReturnType<typeof searchPalette>;
  projectId: string;
  itemProps: ItemProps;
}) {
  return (
    <>
      {groups.map((group) => (
        <RowGroup key={group.title} title={group.title}>
          {group.rows.map((row) => (
            <ResultRow key={row.key} row={row} projectId={projectId} props={itemProps(row.item)} />
          ))}
        </RowGroup>
      ))}
    </>
  );
}

// A 40 px row: the tinted badge, the name (what matched highlighted), what it
// is; on the right the kind word, ↵ on the highlighted one instead.
function ResultRow({
  row,
  projectId,
  props,
}: {
  row: PaletteRow;
  projectId: string;
  props: Record<string, unknown>;
}) {
  const active = props["data-active"] === true;
  return (
    <button
      type="button"
      title={row.title}
      {...props}
      className="flex h-10 flex-none items-center gap-2.5 rounded-lg px-2 text-left outline-none data-[active]:bg-accent"
    >
      <ItemBadge item={row.item} projectId={projectId} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium text-[13px] leading-[1.3]">
          <Marked text={row.title} marks={row.marks} highlight />
        </span>
        <span className="truncate text-[11px] text-muted-foreground leading-[1.35]">
          {row.subtitle}
        </span>
      </span>
      {(active || row.tag) && (
        <span className="flex-none whitespace-nowrap text-[11px] text-muted-foreground">
          {active ? "↵" : row.tag}
        </span>
      )}
    </button>
  );
}

// Columns of a section's chips or tiles (Tailwind needs the whole class).
const COLUMNS: Record<number, string> = {
  1: "grid-cols-1",
  3: "grid-cols-3",
  4: "grid-cols-4",
  6: "grid-cols-6",
};

function Section({
  section,
  projectId,
  itemProps,
  onLink,
}: {
  section: PaletteSection;
  projectId: string;
  itemProps: ItemProps;
  onLink(): void;
}) {
  const link = section.link && (
    <button
      type="button"
      onClick={onLink}
      className="flex-none font-semibold text-[11.5px] text-primary outline-none hover:underline focus-visible:underline"
    >
      {section.link.label}
    </button>
  );
  const columns = COLUMNS[section.columns ?? 4] ?? COLUMNS[4];
  return (
    <div className="flex flex-col gap-1.5">
      {section.title && <SectionTitle aside={link}>{section.title}</SectionTitle>}
      {section.layout === "chips" && (
        <div className={cn("grid gap-1.5", columns)}>
          {section.items.map((item) => (
            <Choice
              key={itemKey(item)}
              item={item}
              props={itemProps(item)}
              className={cn(BORDERED, "flex h-[52px] items-center gap-2 px-2")}
            >
              <ItemBadge item={item} projectId={projectId} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium text-[12px] leading-[1.3]">
                  {describeItem(item).title}
                </span>
                <span className="truncate text-[10.5px] text-muted-foreground leading-[1.35]">
                  {chipSubtitle(item, section.id)}
                </span>
              </span>
            </Choice>
          ))}
        </div>
      )}
      {section.layout === "tiles" && (
        <div className={cn("grid gap-1.5", columns)}>
          {section.items.map((item) => (
            <Choice
              key={itemKey(item)}
              item={item}
              props={itemProps(item)}
              className={cn(
                BORDERED,
                "flex h-[66px] flex-col items-center justify-center gap-[5px] px-1.5",
              )}
            >
              <ItemBadge item={item} projectId={projectId} />
              <span className="line-clamp-2 w-full break-words text-center font-medium text-[12px] leading-[1.2]">
                {describeItem(item).title}
              </span>
            </Choice>
          ))}
        </div>
      )}
      {section.layout === "grid" && (
        <div className="grid grid-cols-6 gap-1">
          {section.items.map((item) => (
            <Choice
              key={itemKey(item)}
              item={item}
              props={itemProps(item)}
              className="flex h-[76px] min-w-0 flex-col items-center justify-center gap-1.5 rounded-lg px-0.5 text-left outline-none transition-colors hover:bg-accent data-[active]:bg-accent"
            >
              <ItemBadge item={item} projectId={projectId} size={30} />
              <span className="line-clamp-2 w-full break-words text-center text-[11px] text-secondary-foreground leading-tight">
                {item.kind === "upload" ? "Загрузить" : describeItem(item).title}
              </span>
            </Choice>
          ))}
        </div>
      )}
      {section.layout === "rows" && (
        <div className="flex flex-col gap-1.5">
          {section.items.map((item) => {
            const words = describeItem(item);
            const content = (
              <>
                <ItemBadge item={item} projectId={projectId} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium text-[12.5px] leading-[1.3]">
                    {words.title}
                  </span>
                  <span className="truncate text-[11px] text-muted-foreground leading-[1.35]">
                    {words.subtitle}
                  </span>
                </span>
              </>
            );
            const look = cn(BORDERED, "flex h-10 flex-none items-center gap-2.5 px-2");
            // «Из выделения» says how; there is nothing to choose.
            return choosable(item) ? (
              <Choice key={itemKey(item)} item={item} props={itemProps(item)} className={look}>
                {content}
              </Choice>
            ) : (
              <div key={itemKey(item)} className={cn(look, "hover:bg-background")}>
                {content}
              </div>
            );
          })}
        </div>
      )}
      {section.layout === "cards" && (
        <div className="grid grid-cols-3 gap-[9px]">
          {section.items.map((item) =>
            item.kind === "diagram" ? (
              <Choice
                key={itemKey(item)}
                item={item}
                props={itemProps(item)}
                className="flex min-w-0 flex-col gap-1.5 rounded-[10px] border bg-background p-2 text-left outline-none transition-[border-color,box-shadow] hover:border-ring/60 data-[active]:border-ring data-[active]:ring-3 data-[active]:ring-ring/15"
              >
                <span className="flex h-[86px] items-center justify-center rounded-md border border-[#eee9e6] bg-white">
                  <DiagramPreview id={item.diagram} />
                </span>
                <span className="font-semibold text-[12.5px] leading-[1.3]">
                  {diagramInfo(item.diagram).name}
                </span>
                <span className="text-[11px] text-muted-foreground leading-[1.35]">
                  {diagramInfo(item.diagram).card}
                </span>
              </Choice>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}

// A chip, tile, row or card that puts its item in.
function Choice({
  item,
  props,
  className,
  children,
}: {
  item: PaletteItem;
  props: Record<string, unknown>;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={describeItem(item).title}
      // A name cut short is whole in the tooltip.
      title={describeItem(item).title}
      {...props}
      className={className}
    >
      {children}
    </button>
  );
}

// The diagrams' cards: a small picture of each, as the design draws it (in
// print colours, on a white sheet).
function DiagramPreview({ id }: { id: PaletteDiagram }) {
  if (id === "sequence") {
    return (
      <svg viewBox="0 0 150 78" className="h-[78px] w-[150px]" aria-hidden>
        <path
          d="M22 14V76M75 14V76M128 14V76"
          stroke="#a58be0"
          strokeWidth={1.2}
          strokeDasharray="2 3"
        />
        <g fill="#eee7fb" stroke="#a58be0">
          <rect x={8} y={2} width={28} height={11} rx={2} />
          <rect x={61} y={2} width={28} height={11} rx={2} />
          <rect x={114} y={2} width={28} height={11} rx={2} />
        </g>
        <g stroke="#4c1d95" strokeWidth={1.3} fill="none">
          <path d="M22 28H72M72 25l3 3-3 3M75 44h50M125 41l3 3-3 3" />
          <path d="M128 60H25" strokeDasharray="3 2" />
          <path d="M25 57l-3 3 3 3" />
        </g>
      </svg>
    );
  }
  if (id === "mindmap") {
    return (
      <svg viewBox="0 0 150 78" className="h-[78px] w-[150px]" aria-hidden>
        <path
          d="M75 39C95 39 100 16 118 16M75 39C95 39 100 39 118 39M75 39C95 39 100 62 118 62M75 39C55 39 50 22 32 22M75 39C55 39 50 56 32 56"
          stroke="#6fb08c"
          strokeWidth={1.4}
          fill="none"
        />
        <rect x={56} y={31} width={38} height={16} rx={8} fill="#14532d" />
        <g fill="#e3f2ea" stroke="#6fb08c">
          <rect x={116} y={10} width={28} height={11} rx={5.5} />
          <rect x={116} y={33} width={28} height={11} rx={5.5} />
          <rect x={116} y={56} width={28} height={11} rx={5.5} />
          <rect x={6} y={16} width={28} height={11} rx={5.5} />
          <rect x={6} y={50} width={28} height={11} rx={5.5} />
        </g>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 150 78" className="h-[78px] w-[150px]" aria-hidden>
      <g fill="#fff" stroke="#d9b84a">
        <rect x={8} y={8} width={50} height={58} rx={3} />
        <rect x={92} y={18} width={50} height={44} rx={3} />
      </g>
      <g fill="#fcf3d2">
        <rect x={8.5} y={8.5} width={49} height={12} />
        <rect x={92.5} y={18.5} width={49} height={12} />
      </g>
      <path d="M12 30h40M12 40h40M12 50h40M96 40h40M96 50h40" stroke="#e7ddb8" />
      <path d="M58 40C75 40 75 45 92 45" stroke="#5c4500" strokeWidth={1.3} fill="none" />
    </svg>
  );
}
