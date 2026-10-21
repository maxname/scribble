// The «+ Вставить» palette (opened by its toolbar button, «/» on «Всё» and
// ⇧A on «Блоки»): a search over everything and its sections — Всё, Блоки,
// Диаграммы, Компоненты, Иконки (Tab / ⇧Tab). The first item is
// highlighted, ↑↓ move, Enter or a click puts it in (the page does:
// `onChoose`), a tile or row can be dragged onto the canvas instead.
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
  choosable,
  chooseOrder,
  cycleTab,
  describeItem,
  diagramInfo,
  emptyActions,
  GROUP_ROWS,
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
import { ItemBadge, KeyCap, Marked, SectionTitle } from "./palette-ui";
import { useProjectComponents } from "./use-components";

// Iconify is asked a moment after the last key.
const ICONIFY_DELAY = 250;
// Words to try in Iconify (English names).
const ICONIFY_WORDS = ["postgres", "kafka", "kubernetes", "nginx", "redis", "server"];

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
              iconify: (found?.icons ?? []).slice(0, GROUP_ROWS),
              sets: Object.fromEntries(
                Object.entries(found?.sets ?? {}).map(([prefix, set]) => [prefix, set.name]),
              ),
            },
            tab,
          )
        : [],
    [searching, query, components, assets, found, tab],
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
      "data-active": i === current || undefined,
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
    <div className="flex min-h-0 flex-col gap-2.5 text-[13px]">
      <label className="flex h-9 flex-none items-center gap-2 rounded-lg border border-input bg-background pr-2 pl-2.5 inset-shadow-field focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
        <Icon icon={IconSearch} className="size-4 flex-none text-muted-foreground" />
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
        <KeyCap>Esc</KeyCap>
      </label>

      <div
        role="tablist"
        aria-label="Разделы"
        className="flex flex-none gap-1 rounded-lg bg-muted p-1"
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
              "h-7 min-w-0 flex-1 rounded-md px-1 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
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
        className="-mx-3 flex max-h-[min(56vh,440px)] min-h-24 flex-col gap-2.5 overflow-y-auto px-3"
      >
        {searching && !empty && (
          <Results groups={groups} projectId={projectId} current={current} itemProps={itemProps} />
        )}
        {empty && (
          <>
            <div className="flex flex-col gap-1">
              <span className="break-words font-medium text-sm">
                Ничего не нашлось по «{query.trim()}»
              </span>
              {iconifyPending && (
                <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
                  <Spinner className="size-3" />
                  Ищу иконки в Iconify
                </span>
              )}
            </div>
            <SectionTitle>Можно так</SectionTitle>
            <div className="-mx-1 flex flex-col">
              {actions.map((row, i) => (
                <ResultRow
                  key={row.key}
                  row={row}
                  projectId={projectId}
                  active={i === current}
                  props={itemProps(row.item)}
                />
              ))}
            </div>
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
              current={current}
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

      <div className="flex flex-none items-center gap-3 border-t pt-2.5 text-[11.5px] text-muted-foreground">
        <span className="flex items-center gap-1">
          <KeyCap>↵</KeyCap> вставить
        </span>
        <span className="flex items-center gap-1">
          <KeyCap>↑↓</KeyCap> выбрать
        </span>
        <span className="flex items-center gap-1">
          <KeyCap>Tab</KeyCap> — раздел
        </span>
        <span className="ml-auto truncate">Ctrl V текста Mermaid → диаграмма</span>
      </div>
    </div>
  );
}

type ItemProps = (item: PaletteItem) => Record<string, unknown> & {
  "data-palette-index": number;
};

function Results({
  groups,
  projectId,
  current,
  itemProps,
}: {
  groups: ReturnType<typeof searchPalette>;
  projectId: string;
  current: number;
  itemProps: ItemProps;
}) {
  return (
    <>
      {groups.map((group) => (
        // biome-ignore lint/a11y/useSemanticElements: a group of results, not form fields (a fieldset's min-content width would also stop the rows from truncating)
        <div
          key={group.title}
          role="group"
          aria-label={group.title}
          className="flex flex-col gap-0.5"
        >
          <SectionTitle>{group.title}</SectionTitle>
          <div className="-mx-1 flex flex-col">
            {group.rows.map((row) => {
              const props = itemProps(row.item);
              return (
                <ResultRow
                  key={row.key}
                  row={row}
                  projectId={projectId}
                  active={props["data-palette-index"] === current}
                  props={props}
                />
              );
            })}
          </div>
        </div>
      ))}
    </>
  );
}

// A 40 px row: the tinted badge, the name (what matched in bold), what it
// is, the kind word; ↵ on the highlighted one.
function ResultRow({
  row,
  projectId,
  active,
  props,
}: {
  row: PaletteRow;
  projectId: string;
  active: boolean;
  props: Record<string, unknown>;
}) {
  return (
    <button
      type="button"
      title={row.title}
      {...props}
      className={cn(
        "flex h-10 flex-none items-center gap-2.5 rounded-[7px] px-1.5 text-left outline-none",
        active && "bg-accent",
      )}
    >
      <ItemBadge item={row.item} projectId={projectId} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium text-[13px] leading-tight">
          <Marked text={row.title} marks={row.marks} />
        </span>
        <span className="truncate text-[11.5px] text-muted-foreground leading-tight">
          {row.subtitle}
        </span>
      </span>
      {row.tag && <span className="flex-none text-[11.5px] text-muted-foreground">{row.tag}</span>}
      {active && <KeyCap>↵</KeyCap>}
    </button>
  );
}

function Section({
  section,
  projectId,
  current,
  itemProps,
  onLink,
}: {
  section: PaletteSection;
  projectId: string;
  current: number;
  itemProps: ItemProps;
  onLink(): void;
}) {
  const link = section.link && (
    <button
      type="button"
      onClick={onLink}
      className="flex-none font-medium text-[11.5px] text-primary outline-none hover:underline focus-visible:underline"
    >
      {section.link.label}
    </button>
  );
  const isActive = (item: PaletteItem) => itemProps(item)["data-palette-index"] === current;
  return (
    <div className="flex flex-col gap-1.5">
      {section.title && <SectionTitle aside={link}>{section.title}</SectionTitle>}
      {section.layout === "chips" && (
        <div className="grid grid-cols-4 gap-1">
          {section.items.map((item) => (
            <Choice key={itemKey(item)} item={item} active={isActive(item)} props={itemProps(item)}>
              <span className="flex h-11 items-center gap-1.5 px-1">
                <ItemBadge item={item} projectId={projectId} size={26} />
                <span className="flex min-w-0 flex-col">
                  <span
                    className={cn(
                      "font-medium text-[12px] leading-tight",
                      section.id === "recent" ? "truncate" : "line-clamp-2 break-words",
                    )}
                  >
                    {describeItem(item).title}
                  </span>
                  {/* What a recent insert is. */}
                  {section.id === "recent" && (
                    <span className="truncate text-[11px] text-muted-foreground leading-tight">
                      {describeItem(item).tag}
                    </span>
                  )}
                </span>
              </span>
            </Choice>
          ))}
        </div>
      )}
      {section.layout === "tiles" && (
        <div className="grid grid-cols-6 gap-1">
          {section.items.map((item) => (
            <Choice key={itemKey(item)} item={item} active={isActive(item)} props={itemProps(item)}>
              <span className="flex h-[76px] flex-col items-center justify-center gap-1.5 px-0.5">
                <ItemBadge item={item} projectId={projectId} size={30} />
                <span className="line-clamp-2 w-full break-words text-center text-[11px] text-secondary-foreground leading-tight">
                  {item.kind === "upload" ? "Загрузить" : describeItem(item).title}
                </span>
              </span>
            </Choice>
          ))}
        </div>
      )}
      {section.layout === "rows" && section.id === "diagrams" && (
        <div className="grid grid-cols-3 gap-1">
          {section.items.map((item) => (
            <Choice key={itemKey(item)} item={item} active={isActive(item)} props={itemProps(item)}>
              <span className="flex h-11 items-center gap-2 px-1.5">
                <ItemBadge item={item} projectId={projectId} />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium text-[12.5px] leading-tight">
                    {describeItem(item).title}
                  </span>
                  <span className="truncate text-[11px] text-muted-foreground leading-tight">
                    {describeItem(item).subtitle}
                  </span>
                </span>
              </span>
            </Choice>
          ))}
        </div>
      )}
      {section.layout === "rows" && section.id !== "diagrams" && (
        <div className="-mx-1 flex flex-col">
          {section.items.map((item) => {
            const words = describeItem(item);
            const content = (
              <>
                <ItemBadge item={item} projectId={projectId} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium text-[13px] leading-tight">
                    {words.title}
                  </span>
                  <span className="truncate text-[11.5px] text-muted-foreground leading-tight">
                    {words.subtitle}
                  </span>
                </span>
              </>
            );
            // «Из выделения» says how; there is nothing to choose.
            return choosable(item) ? (
              <button
                key={itemKey(item)}
                type="button"
                title={words.title}
                {...itemProps(item)}
                className={cn(
                  "flex h-10 items-center gap-2.5 rounded-[7px] px-1.5 text-left outline-none",
                  isActive(item) && "bg-accent",
                )}
              >
                {content}
                {isActive(item) && <KeyCap>↵</KeyCap>}
              </button>
            ) : (
              <div key={itemKey(item)} className="flex h-10 items-center gap-2.5 px-1.5">
                {content}
              </div>
            );
          })}
        </div>
      )}
      {section.layout === "cards" && (
        <div className="flex gap-2">
          {section.items.map((item) =>
            item.kind === "diagram" ? (
              <Choice
                key={itemKey(item)}
                item={item}
                active={isActive(item)}
                props={itemProps(item)}
                className="w-[182px] flex-none border"
              >
                <span className="flex flex-col gap-1.5 p-1.5">
                  <span className="flex h-21 items-center justify-center rounded-md bg-document">
                    <DiagramPreview id={item.diagram} />
                  </span>
                  <span className="flex flex-col px-0.5 pb-0.5">
                    <span className="truncate font-medium text-[13px]">
                      {diagramInfo(item.diagram).name}
                    </span>
                    <span className="truncate text-[11.5px] text-muted-foreground">
                      {diagramInfo(item.diagram).card}
                    </span>
                  </span>
                </span>
              </Choice>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}

// A tile or a card: highlighted like a row.
function Choice({
  item,
  active,
  props,
  className,
  children,
}: {
  item: PaletteItem;
  active: boolean;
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
      className={cn(
        "min-w-0 rounded-lg text-left outline-none transition-colors hover:bg-accent",
        active && "bg-accent",
        className,
      )}
    >
      {children}
    </button>
  );
}

// The diagrams' cards: a small picture of each (in print colours, on the
// paper tone).
function DiagramPreview({ id }: { id: PaletteDiagram }) {
  const ink = "#57504b";
  const line = { stroke: ink, strokeWidth: 1.2, fill: "none", strokeLinecap: "round" } as const;
  if (id === "sequence") {
    return (
      <svg viewBox="0 0 160 80" className="h-[72px] w-[150px]" aria-hidden>
        {[24, 80, 136].map((x, i) => (
          <g key={x}>
            <rect
              x={x - 18}
              y={6}
              width={36}
              height={14}
              rx={3}
              fill={["#fdebdd", "#e6eefb", "#e3f2ea"][i]}
              stroke={["#e39a62", "#7fa0da", "#6fb08c"][i]}
            />
            <path d={`M${x} 20V76`} {...line} strokeDasharray="2 2.5" opacity={0.6} />
          </g>
        ))}
        <rect x={77} y={30} width={6} height={30} rx={1} fill="#e6eefb" stroke="#7fa0da" />
        <path d="M24 32H76M71 29l5 3-5 3" {...line} />
        <path d="M83 44H135M130 41l5 3-5 3" {...line} />
        <path d="M135 52H84M89 49l-5 3 5 3" {...line} strokeDasharray="3 2" />
        <path d="M76 66H25M30 63l-5 3 5 3" {...line} strokeDasharray="3 2" />
      </svg>
    );
  }
  if (id === "mindmap") {
    return (
      <svg viewBox="0 0 160 80" className="h-[72px] w-[150px]" aria-hidden>
        <path
          d="M66 40C52 40 50 18 34 18M66 40C52 40 50 62 34 62"
          stroke="#e39a62"
          strokeWidth={2}
          fill="none"
        />
        <path
          d="M94 40c14 0 16-22 32-22M94 40c14 0 16 22 32 22"
          stroke="#7fa0da"
          strokeWidth={2}
          fill="none"
        />
        <rect x={60} y={31} width={40} height={18} rx={9} fill="#3b3430" />
        <rect x={10} y={12} width={26} height={12} rx={6} fill="#fdebdd" stroke="#e39a62" />
        <rect x={10} y={56} width={26} height={12} rx={6} fill="#fdebdd" stroke="#e39a62" />
        <rect x={124} y={12} width={26} height={12} rx={6} fill="#e6eefb" stroke="#7fa0da" />
        <rect x={124} y={56} width={26} height={12} rx={6} fill="#e6eefb" stroke="#7fa0da" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 160 80" className="h-[72px] w-[150px]" aria-hidden>
      {[
        { x: 12, y: 10, tone: ["#fcf3d2", "#d2ae3c"] },
        { x: 100, y: 22, tone: ["#e6eefb", "#7fa0da"] },
      ].map(({ x, y, tone }) => (
        <g key={x}>
          <rect x={x} y={y} width={48} height={52} rx={4} fill="#ffffff" stroke={tone[1]} />
          <path d={`M${x} ${y + 12}h48`} stroke={tone[1]} />
          <rect x={x + 0.5} y={y + 0.5} width={47} height={11.5} rx={3.5} fill={tone[0]} />
          {[22, 32, 42].map((dy) => (
            <path
              key={dy}
              d={`M${x + 6} ${y + dy}h${dy === 22 ? 22 : 30}`}
              {...line}
              opacity={0.55}
            />
          ))}
        </g>
      ))}
      <path d="M60 42H80V44H100" {...line} />
      <path d="M95 40l5 4-5 4M60 38v8" {...line} />
    </svg>
  );
}
