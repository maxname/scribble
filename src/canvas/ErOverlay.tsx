import {
  type KeyboardEvent as KeyPress,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { plural } from "@/lib/plural";
import { ComboField } from "./ComboField";
import type { CanvasEditor, Selection } from "./editor";
import { TABLE_HEADER, TABLE_ROW, type TableColumn } from "./er";
import { erDrawnColumn, erTypeOptions, layoutEr } from "./er-diagram";
import type { Point } from "./geometry";

type ErState = NonNullable<Selection["er"]>;

// A press moves this far (screen px) before it drags a table.
const DRAG_SLOP = 3;

// The data model being edited, over the canvas (the spec's 2.9): clear
// fields over each table — its header (a click picks it, a drag moves it,
// Enter adds a column), its columns' rows (a click picks one, a double-click
// or Enter renames it in place, the dot on the right pulled to another
// table's column makes a foreign key), «+ ещё N колонок» / «развернуть»,
// and «+ Колонка · Enter» under the picked table. What shows comes from the
// model (re-rendered when it changes); where it is, from the editor every
// frame (`erPlaces`: written to the tables' styles, not React state). A
// dragged table is drawn by the editor where it would go and written once,
// when it is let go. The wheel, a pinch and a middle or Space press pan and
// zoom the canvas over it.
export function ErOverlay({ editor, er }: { editor: CanvasEditor; er: ErState }) {
  const { settings, picked, edit } = er;
  const laid = layoutEr(settings, undefined, erDrawnColumn(picked));
  const types = erTypeOptions(settings);
  const root = useRef<HTMLElement>(null);
  const boxes = useRef(new Map<string, HTMLDivElement>());
  const link = useRef<SVGPathElement>(null);
  const [connection, setConnection] = useState<{ table: string; column: string } | null>(null);
  const linkFrom = useRef<Point | null>(null);

  // Every frame: the tables' boxes on screen, and the model's zoom.
  const place = useRef(() => {});
  place.current = () => {
    const places = editor.erPlaces();
    root.current?.style.setProperty("--z", String(places?.zoom ?? 1));
    for (const [id, div] of boxes.current) {
      const box = places?.tables.get(id)?.screen;
      div.style.visibility = box ? "visible" : "hidden";
      if (!box) continue;
      div.style.transform = `translate(${box.x}px, ${box.y}px)`;
      div.style.width = `${box.width}px`;
      div.style.height = `${box.height}px`;
    }
  };
  useLayoutEffect(() => place.current());
  useEffect(() => editor.onFrame(() => place.current()), [editor]);

  // Over the fields the canvas still pans and zooms.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => editor.wheel(event);
    const press = (event: PointerEvent) => {
      if (!editor.pansOn(event)) return;
      // The canvas first (it starts nothing on a press already handled).
      editor.panFrom(event);
      event.preventDefault();
      event.stopPropagation();
    };
    // No autoscroll on a middle press.
    const middle = (event: MouseEvent) => {
      if (event.button === 1) event.preventDefault();
    };
    element.addEventListener("wheel", wheel, { passive: false });
    element.addEventListener("pointerdown", press, true);
    element.addEventListener("mousedown", middle, true);
    return () => {
      element.removeEventListener("wheel", wheel);
      element.removeEventListener("pointerdown", press, true);
      element.removeEventListener("mousedown", middle, true);
    };
  }, [editor]);

  // A column's dot pulled: a dashed line to the pointer; let go on another
  // table's column, a foreign key.
  useEffect(() => {
    if (!connection) return;
    const move = (event: PointerEvent) => {
      const host = root.current?.getBoundingClientRect();
      const from = linkFrom.current;
      if (!host || !from || !link.current) return;
      const x = event.clientX - host.x;
      const y = event.clientY - host.y;
      link.current.setAttribute("d", `M${from.x},${from.y} H${(from.x + x) / 2} V${y} H${x}`);
    };
    const end = (event: PointerEvent) => {
      const target = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>("[data-er-column]");
      if (target?.dataset.erTable && target.dataset.erColumn) {
        editor.connectEr(
          { table: connection.table, column: connection.column },
          { table: target.dataset.erTable, column: target.dataset.erColumn },
        );
      }
      setConnection(null);
    };
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setConnection(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end, { once: true });
    window.addEventListener("keydown", cancel, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("keydown", cancel, true);
    };
  }, [connection, editor]);

  return (
    <section
      ref={root}
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
      aria-label="Редактирование модели данных"
    >
      {laid.tables.map((table) => {
        const name = table.table.name;
        const full = table.table.schema ? `${table.table.schema}.${name}` : name;
        const total = table.table.columns.length;
        const chosen = picked?.table === table.id && !picked.relation;
        return (
          <div
            key={table.id}
            ref={(element) => {
              if (element) boxes.current.set(table.id, element);
              else boxes.current.delete(table.id);
            }}
            className="invisible absolute top-0 left-0"
          >
            <TableHeader
              editor={editor}
              table={table.id}
              label={full}
              onPick={() => editor.pickEr(table.id)}
            />
            {table.rows.columns.map((column, index) => (
              <ColumnRow
                key={column.id}
                editor={editor}
                table={table.id}
                tableName={name}
                column={column}
                index={index}
                editing={edit?.table === table.id && edit.column === column.id}
                types={types}
                typeWidth={table.types}
                onConnect={(from) => {
                  linkFrom.current = from;
                  link.current?.setAttribute("d", "");
                  setConnection({ table: table.id, column: column.id });
                }}
              />
            ))}
            {(table.rows.more > 0 || table.rows.folded) && (
              <button
                type="button"
                className="pointer-events-auto absolute left-0 w-full outline-none hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-ring"
                style={{
                  top: `calc(var(--z) * ${TABLE_HEADER + table.rows.columns.length * TABLE_ROW}px)`,
                  height: `calc(var(--z) * ${TABLE_ROW}px)`,
                }}
                aria-label={
                  table.rows.folded
                    ? `Развернуть таблицу ${name}`
                    : `Показать все ${total} ${plural(total, ["колонку", "колонки", "колонок"])} ${name}`
                }
                onPointerDown={(event) => event.preventDefault()}
                onClick={() =>
                  editor.setErTable(
                    table.id,
                    table.rows.folded ? { collapsed: false } : { shown: total },
                  )
                }
              />
            )}
            {chosen && (
              <button
                type="button"
                className="pointer-events-auto absolute left-0 flex h-6 min-w-30 items-center justify-between gap-1.5 rounded-md border border-ring/60 border-dashed bg-card/95 px-3 font-medium text-[12px] text-primary shadow-control hover:bg-primary-soft"
                style={{ top: "calc(100% + 6px)", width: "100%" }}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => editor.addErColumn(table.id)}
              >
                + Колонка
                <span className="font-mono font-normal text-[10.5px] opacity-75">Enter</span>
              </button>
            )}
          </div>
        );
      })}
      {connection && (
        <>
          <svg className="absolute inset-0 h-full w-full overflow-visible text-primary" aria-hidden>
            <path
              ref={link}
              stroke="currentColor"
              strokeWidth={2}
              fill="none"
              strokeDasharray="5 4"
            />
          </svg>
          <div className="absolute bottom-20 left-1/2 -translate-x-1/2 rounded-lg border bg-card px-3 py-2 text-xs shadow-panel">
            Отпустите на колонке другой таблицы, чтобы создать внешний ключ
          </div>
        </>
      )}
      {er.link && !connection && (
        <div className="absolute bottom-20 left-1/2 -translate-x-1/2 rounded-lg border bg-card px-3 py-2 text-xs shadow-panel">
          Щёлкните колонку другой таблицы, чтобы создать внешний ключ · Esc — отменить
        </div>
      )}
    </section>
  );
}

// A table's header: a click picks the table, a drag moves it (drawn by the
// editor while it moves, written once when let go), Enter adds a column.
function TableHeader({
  editor,
  table,
  label,
  onPick,
}: {
  editor: CanvasEditor;
  table: string;
  label: string;
  onPick(): void;
}) {
  const drag = useRef<{ client: Point; world: Point; zoom: number; moved: boolean } | null>(null);
  return (
    <button
      type="button"
      aria-label={`Выбрать таблицу ${label}`}
      title={label}
      className="pointer-events-auto absolute top-0 left-0 w-full cursor-move rounded-t-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{ height: `calc(var(--z) * ${TABLE_HEADER}px)` }}
      onFocus={onPick}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        event.stopPropagation();
        onPick();
        editor.addErColumn(table);
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        // The focus stays where it was (Space still pans, keys still reach
        // the canvas).
        event.preventDefault();
        const at = editor.erPlaces();
        const place = at?.tables.get(table);
        if (!at || !place) return;
        drag.current = {
          client: { x: event.clientX, y: event.clientY },
          world: place.world,
          zoom: at.camera,
          moved: false,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const value = drag.current;
        if (!value) return;
        const dx = event.clientX - value.client.x;
        const dy = event.clientY - value.client.y;
        if (!value.moved && Math.hypot(dx, dy) < DRAG_SLOP) return;
        value.moved = true;
        editor.previewErTable(table, {
          x: value.world.x + dx / value.zoom,
          y: value.world.y + dy / value.zoom,
        });
      }}
      onPointerUp={() => {
        const value = drag.current;
        drag.current = null;
        if (value?.moved) editor.dropErTable();
        else if (value) onPick();
      }}
      onPointerCancel={() => {
        drag.current = null;
        editor.cancelErTableDrag();
      }}
    />
  );
}

// A column's row: a click picks it, a double-click or Enter renames it in
// place (`editing`: its name and type fields), its dot on the right starts
// a foreign key. Its words in full in the tooltip (the canvas may cut them).
function ColumnRow({
  editor,
  table,
  tableName,
  column,
  index,
  editing,
  types,
  typeWidth,
  onConnect,
}: {
  editor: CanvasEditor;
  table: string;
  tableName: string;
  column: TableColumn;
  index: number;
  editing: boolean;
  types: readonly string[];
  typeWidth: number;
  onConnect(from: Point): void;
}) {
  return (
    <div
      data-er-table={table}
      data-er-column={column.id}
      className="pointer-events-auto absolute left-0 w-full"
      style={{
        top: `calc(var(--z) * ${TABLE_HEADER + index * TABLE_ROW}px)`,
        height: `calc(var(--z) * ${TABLE_ROW}px)`,
      }}
    >
      {editing ? (
        <ColumnFields
          editor={editor}
          table={table}
          column={column}
          types={types}
          typeWidth={typeWidth}
        />
      ) : (
        <button
          type="button"
          aria-label={`Колонка ${tableName}.${column.name}`}
          title={column.type ? `${column.name} · ${column.type}` : column.name}
          className="absolute inset-0 w-full outline-none hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-ring"
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => editor.pickEr(table, column.id)}
          onFocus={() => editor.pickEr(table, column.id)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            event.stopPropagation();
            editor.editErColumn(table, column.id);
          }}
          onDoubleClick={() => editor.editErColumn(table, column.id)}
        />
      )}
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Связать ${tableName}.${column.name}`}
        title="Потяните к колонке другой таблицы"
        className="absolute top-1/2 -right-1.25 size-2.5 -translate-y-1/2 rounded-full border-2 border-primary bg-card outline-none"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          editor.pickEr(table, column.id);
          const box = event.currentTarget.getBoundingClientRect();
          const host = event.currentTarget.closest("section")?.getBoundingClientRect();
          onConnect({
            x: box.x + box.width / 2 - (host?.x ?? 0),
            y: box.y + box.height / 2 - (host?.y ?? 0),
          });
        }}
      />
    </div>
  );
}

// The picked column's name and type, typed over its row (the design's 2.9):
// two white fields on the row — the name ringed, the type with its list of
// the model's and the usual types (⇕, ↑↓). Enter keeps them and adds the
// next column (renamed in place: typing goes on), Esc drops them, leaving
// the fields keeps them; a type picked from the list is kept at once.
function ColumnFields({
  editor,
  table,
  column,
  types,
  typeWidth,
}: {
  editor: CanvasEditor;
  table: string;
  column: TableColumn;
  // What the type's list offers (er-diagram.ts `erTypeOptions`).
  types: readonly string[];
  // The table's type column (its own units; 0: types hidden).
  typeWidth: number;
}) {
  const [name, setName] = useState(column.name);
  const [type, setType] = useState(column.type);
  // The latest words, for leaving (a pick from the list writes at once).
  const latest = useRef({ name, type });
  latest.current = { name, type };
  const done = useRef(false);
  const first = useRef<HTMLInputElement>(null);
  // Its name selected to be typed over, once.
  useEffect(() => {
    first.current?.focus({ preventScroll: true });
    first.current?.select();
  }, []);
  const keep = () => {
    if (done.current) return;
    done.current = true;
    const words = latest.current;
    if (words.name !== column.name || words.type !== column.type) {
      editor.setErColumn(table, column.id, words);
    }
  };
  const key = (event: KeyPress<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      keep();
      editor.addErColumn(table);
    } else if (event.key === "Escape") {
      event.preventDefault();
      done.current = true;
      editor.finishErEdit(column.id);
    }
  };
  // Print paper and ink: the fields lie on the table in both themes.
  const field = "h-full rounded-[4px] border bg-white text-[#28211d] font-mono font-medium";
  const font = { fontSize: "calc(var(--z) * 11px)" };
  return (
    <fieldset
      className="absolute inset-0 flex min-w-0 items-stretch bg-white"
      style={{
        gap: "calc(var(--z) * 6px)",
        padding:
          "calc(var(--z) * 2px) calc(var(--z) * 4px) calc(var(--z) * 2px) calc(var(--z) * 2px)",
      }}
      onBlur={(event) => {
        const next = event.relatedTarget as Element | null;
        if (event.currentTarget.contains(next) || next?.closest("[data-combo-popup]")) return;
        keep();
        editor.finishErEdit(column.id);
      }}
    >
      <input
        aria-label="Имя колонки на схеме"
        ref={first}
        className={`${field} min-w-0 flex-1 border-(--document-ring) px-1.5 outline-none ring-3 ring-(--document-ring)/18`}
        style={font}
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={key}
      />
      <ComboField
        label="Тип колонки на схеме"
        value={type}
        items={types}
        className={`${field} flex-none border-[#ddd8d5] pl-1.5`}
        inputClassName="h-full bg-transparent"
        inputStyle={font}
        onKeyDown={key}
        onValueChange={(next, picked) => {
          setType(next);
          if (picked && next !== column.type) {
            latest.current = { name: latest.current.name, type: next };
            editor.setErColumn(table, column.id, latest.current);
          }
        }}
        style={{ width: `calc(var(--z) * ${Math.max(96, typeWidth + 30)}px)` }}
      />
    </fieldset>
  );
}
