import { IconSearch } from "@tabler/icons-react";
import { cn } from "cn";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAssets } from "@/api/queries";
import { Icon } from "@/components/icon";
import { AssetImage } from "./IconLibrary";
import { SHAPE_DRAG_TYPE, ShapeGlyph, useRecentShapes } from "./ShapeGlyph";
import { KeyCap, Marked, SectionTitle } from "./ShapeLibrary";
import {
  iconFitsShape,
  SHAPE_CATEGORIES,
  SHAPES,
  type ShapeId,
  searchShapes,
  shapeInfo,
} from "./shapes";

const MAX_SHAPES = 6;
const MAX_COMBOS = 3;

interface Row {
  id: ShapeId;
  icon?: { id: string; name: string };
}

// «/» on the canvas: a search under the pointer — shapes by name or first
// letters, and shapes together with a fitting image from the project's
// library («База данных · PostgreSQL»). ↑↓ choose, ↵ puts it there, Esc closes.
export function QuickInsert({
  projectId,
  at,
  onInsert,
  onClose,
}: {
  projectId: string;
  // Canvas px (inside the canvas container).
  at: { x: number; y: number };
  onInsert(id: ShapeId, icons: string[]): void;
  onClose(): void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const assets = useAssets(projectId).data ?? [];
  const recent = useRecentShapes((state) => state.ids);
  const addRecent = useRecentShapes((state) => state.add);
  const panel = useRef<HTMLDivElement>(null);
  // Below-right of the point, flipped to stay inside the canvas.
  const [place, setPlace] = useState({ left: at.x + 12, top: at.y + 12 });
  useLayoutEffect(() => {
    const el = panel.current;
    const parent = el?.offsetParent as HTMLElement | null;
    if (!el || !parent) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const right = at.x + 12 + w > parent.clientWidth - 8;
    const below = at.y + 12 + h > parent.clientHeight - 8;
    const left = Math.max(8, right ? at.x - 12 - w : at.x + 12);
    const top = Math.max(8, below ? at.y - 12 - h : at.y + 12);
    setPlace((p) => (p.left === left && p.top === top ? p : { left, top }));
  });
  // Focus without scrolling the canvas container (it must never move).
  useEffect(() => input.current?.focus({ preventScroll: true }), []);

  const { shapes, combos } = useMemo(() => {
    const found = query.trim()
      ? searchShapes(query)
      : [...recent.map((id) => shapeInfo(id)), ...SHAPES.filter((s) => !recent.includes(s.id))].map(
          (shape) => ({ shape, marks: [] as [number, number][] }),
        );
    const shapes = found.slice(0, MAX_SHAPES);
    // Images that go with the shapes found (or whose name is the query).
    const q = query.trim().toLowerCase();
    const combos: Row[] = [];
    for (const asset of assets) {
      const byName = q.length > 1 && asset.name.toLowerCase().includes(q);
      const shape =
        found.find((m) => m.shape.category !== "basic" && iconFitsShape(asset.name, m.shape))
          ?.shape ?? (byName ? SHAPES.find((s) => iconFitsShape(asset.name, s)) : undefined);
      if (shape && (q || byName))
        combos.push({ id: shape.id, icon: { id: asset.id, name: asset.name } });
      if (combos.length >= MAX_COMBOS) break;
    }
    return { shapes, combos };
  }, [query, assets, recent]);

  const rows: Row[] = [...shapes.map((m) => ({ id: m.shape.id })), ...combos];
  const choose = (row: Row | undefined) => {
    if (!row) return;
    addRecent(row.id);
    onInsert(row.id, row.icon ? [row.icon.id] : []);
  };

  return (
    <>
      {/* The insertion point. */}
      <div
        aria-hidden
        className="pointer-events-none absolute z-20 size-3 -translate-x-1/2 -translate-y-1/2"
        style={{ left: at.x, top: at.y }}
      >
        <span className="absolute top-0 left-1.25 h-3 w-0.5 bg-ring" />
        <span className="absolute top-1.25 left-0 h-0.5 w-3 bg-ring" />
      </div>
      <div
        ref={panel}
        role="dialog"
        aria-label="Быстрая вставка"
        className="absolute z-20 flex w-80 flex-col gap-2 rounded-xl border bg-popover p-3 text-[13px] text-popover-foreground shadow-float"
        style={place}
      >
        <label className="flex h-8 items-center gap-2 rounded-lg border border-ring bg-background pr-2 pl-2.5 ring-3 ring-ring/18">
          <Icon icon={IconSearch} className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            ref={input}
            value={query}
            aria-label="Найти фигуру"
            placeholder="Фигура или иконка"
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onBlur={onClose}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const step = event.key === "ArrowDown" ? 1 : -1;
                setActive((i) => (rows.length ? (i + step + rows.length) % rows.length : 0));
              } else if (event.key === "Enter") {
                event.preventDefault();
                choose(rows[active]);
              } else if (event.key === "Escape") {
                event.preventDefault();
                onClose();
              }
            }}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
          />
          <KeyCap>/</KeyCap>
        </label>
        {shapes.length > 0 && <SectionTitle>Фигуры</SectionTitle>}
        <div className="-mx-1 flex flex-col">
          {shapes.map((match, i) => (
            <ResultRow
              key={match.shape.id}
              active={i === active}
              onHover={() => setActive(i)}
              onPick={() => choose(rows[i])}
              id={match.shape.id}
              title={<Marked text={match.shape.name} marks={match.marks} />}
              aside={SHAPE_CATEGORIES.find((c) => c.id === match.shape.category)?.name ?? ""}
            />
          ))}
        </div>
        {combos.length > 0 && <SectionTitle>С иконкой проекта</SectionTitle>}
        <div className="-mx-1 flex flex-col">
          {combos.map((row, j) => {
            const i = shapes.length + j;
            return (
              <ResultRow
                key={`${row.id}-${row.icon?.id}`}
                active={i === active}
                onHover={() => setActive(i)}
                onPick={() => choose(row)}
                id={row.id}
                icon={
                  row.icon && (
                    <AssetImage projectId={projectId} assetId={row.icon.id} className="size-4" />
                  )
                }
                title={`${shapeInfo(row.id).name} · ${row.icon?.name}`}
                aside="фигура + иконка"
              />
            );
          })}
        </div>
        {rows.length === 0 && (
          <p className="py-3 text-center text-muted-foreground text-xs">Ничего не нашлось</p>
        )}
        <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <KeyCap>↑</KeyCap>
            <KeyCap>↓</KeyCap> выбрать
          </span>
          <span className="flex items-center gap-1">
            <KeyCap>↵</KeyCap> вставить
          </span>
          <span className="flex items-center gap-1">
            <KeyCap>Esc</KeyCap> закрыть
          </span>
        </div>
      </div>
    </>
  );
}

function ResultRow({
  id,
  icon,
  title,
  aside,
  active,
  onHover,
  onPick,
}: {
  id: ShapeId;
  icon?: React.ReactNode;
  title: React.ReactNode;
  aside: string;
  active: boolean;
  onHover(): void;
  onPick(): void;
}) {
  return (
    <button
      type="button"
      // Keeps the focus in the search field.
      onMouseDown={(event) => event.preventDefault()}
      onMouseEnter={onHover}
      onClick={onPick}
      draggable
      onDragStart={(event) => event.dataTransfer.setData(SHAPE_DRAG_TYPE, id)}
      className={cn(
        "flex h-10 items-center gap-2.5 rounded-[7px] px-2 text-left outline-none",
        active && "bg-accent",
      )}
    >
      <span className="relative flex h-7 w-8.5 shrink-0 items-center justify-center">
        <ShapeGlyph id={id} width={34} height={24} />
        {icon && <span className="absolute inset-0 flex items-center justify-center">{icon}</span>}
      </span>
      <span className="min-w-0 flex-1 truncate">{title}</span>
      <span className="whitespace-nowrap text-[11.5px] text-muted-foreground">{aside}</span>
      {active && <KeyCap>↵</KeyCap>}
    </button>
  );
}
