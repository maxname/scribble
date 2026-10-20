import { useCallback, useEffect, useRef, useState } from "react";
import type { CanvasEditor } from "./editor";
import { TABLE_HEADER, TABLE_ROW } from "./er";
import type { ErPick } from "./er-diagram";

// Transparent hit areas stay exactly over the rendered rows. Only the name
// and type being edited become inputs; tables remain part of the canvas.
export function ErOverlay({ editor }: { editor: CanvasEditor }) {
  const [layout, setLayout] = useState(() => editor.erOverlay());
  const [editing, setEditing] = useState<{
    table: string;
    column: string;
    name: string;
    type: string;
  } | null>(null);
  const [connection, setConnection] = useState<ErPick | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const root = useRef<HTMLElement>(null);
  const drag = useRef<{
    table: string;
    x: number;
    y: number;
    clientX: number;
    clientY: number;
    zoom: number;
  } | null>(null);
  const focusName = useCallback((input: HTMLInputElement | null) => {
    input?.focus();
  }, []);
  useEffect(() => {
    const update = () => setLayout(editor.erOverlay());
    update();
    return editor.onFrame(update);
  }, [editor]);
  const commit = () => {
    if (editing)
      editor.setErColumn(editing.table, editing.column, { name: editing.name, type: editing.type });
    setEditing(null);
  };
  useEffect(() => {
    if (!connection) return;
    const end = (event: PointerEvent) => {
      const target = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>("[data-er-column]");
      if (target?.dataset.erTable && target.dataset.erColumn)
        editor.connectEr(connection, {
          table: target.dataset.erTable,
          column: target.dataset.erColumn,
        });
      setConnection(null);
    };
    const move = (event: PointerEvent) => {
      const box = root.current?.getBoundingClientRect();
      if (box) setCursor({ x: event.clientX - box.x, y: event.clientY - box.y });
    };
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setConnection(null);
        setCursor(null);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("keydown", cancel, true);
    window.addEventListener("pointerup", end, { once: true });
    return () => {
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("keydown", cancel, true);
    };
  }, [connection, editor]);
  if (!layout) return null;
  const zoom = layout.zoom;
  return (
    <section
      ref={root}
      className="pointer-events-none absolute inset-0 z-10"
      aria-label="Редактирование модели данных"
    >
      {layout.tables.map((table) => (
        <div
          key={table.id}
          className="absolute"
          style={{
            left: table.box.x,
            top: table.box.y,
            width: table.box.width,
            height: table.box.height,
          }}
        >
          <button
            type="button"
            aria-label={`Выбрать таблицу ${table.table.name}`}
            className="pointer-events-auto absolute left-0 top-0 w-full cursor-move rounded-t-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
            style={{ height: TABLE_HEADER * zoom }}
            onFocus={() => editor.pickEr(table.id)}
            onClick={() => editor.pickEr(table.id)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.stopPropagation();
                editor.addErColumn(table.id);
              }
            }}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              commit();
              editor.pickEr(table.id);
              editor.beginErTableDrag(table.id);
              drag.current = {
                table: table.id,
                x: table.x,
                y: table.y,
                clientX: event.clientX,
                clientY: event.clientY,
                zoom,
              };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              const value = drag.current;
              if (value?.table === table.id)
                editor.moveErTable(
                  table.id,
                  value.x + (event.clientX - value.clientX) / value.zoom,
                  value.y + (event.clientY - value.clientY) / value.zoom,
                );
            }}
            onPointerUp={() => {
              drag.current = null;
              editor.endErTableDrag();
            }}
            onPointerCancel={() => {
              drag.current = null;
              editor.endErTableDrag();
            }}
          />
          {table.columns.map((column, index) => {
            const active = editing?.table === table.id && editing.column === column.id;
            return (
              <div
                key={column.id}
                data-er-table={table.id}
                data-er-column={column.id}
                className="pointer-events-auto absolute left-0 w-full"
                style={{ top: (TABLE_HEADER + index * TABLE_ROW) * zoom, height: TABLE_ROW * zoom }}
              >
                {active ? (
                  <fieldset
                    className="absolute inset-0 flex bg-card ring-2 ring-ring"
                    onBlur={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node)) commit();
                    }}
                  >
                    <input
                      aria-label="Имя колонки на схеме"
                      ref={focusName}
                      className="min-w-0 flex-1 bg-transparent px-2 font-mono outline-none"
                      style={{ fontSize: 11 * zoom }}
                      value={editing.name}
                      onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Enter") {
                          commit();
                          editor.addErColumn(table.id);
                        }
                        if (e.key === "Escape") setEditing(null);
                      }}
                    />
                    <input
                      aria-label="Тип колонки на схеме"
                      className="min-w-0 w-1/3 bg-transparent px-1 font-mono outline-none"
                      style={{ fontSize: 10 * zoom }}
                      value={editing.type}
                      onChange={(e) => setEditing({ ...editing, type: e.target.value })}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Enter") {
                          commit();
                          editor.addErColumn(table.id);
                        }
                        if (e.key === "Escape") setEditing(null);
                      }}
                    />
                  </fieldset>
                ) : (
                  <button
                    type="button"
                    aria-label={`Колонка ${table.table.name}.${column.name}`}
                    title="Двойной клик — изменить имя и тип"
                    className="absolute inset-0 w-full outline-none hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => {
                      commit();
                      editor.pickEr(table.id, column.id);
                    }}
                    onFocus={() => editor.pickEr(table.id, column.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        event.stopPropagation();
                        editor.addErColumn(table.id);
                      }
                    }}
                    onDoubleClick={() => {
                      editor.pickEr(table.id, column.id);
                      setEditing({
                        table: table.id,
                        column: column.id,
                        name: column.name,
                        type: column.type,
                      });
                    }}
                  />
                )}
                <button
                  type="button"
                  aria-label={`Связать ${table.table.name}.${column.name}`}
                  title="Потяните к колонке другой таблицы"
                  className="absolute top-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-card outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  style={{ right: -5, width: 10, height: 10 }}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    event.preventDefault();
                    commit();
                    editor.pickEr(table.id, column.id);
                    setConnection({ table: table.id, column: column.id });
                  }}
                />
              </div>
            );
          })}
          <button
            type="button"
            className="pointer-events-auto absolute left-0 w-full rounded-b-md border border-border bg-card/95 text-muted-foreground shadow-sm hover:text-foreground"
            style={{
              top: table.box.height + 4,
              height: 24 * Math.max(0.8, zoom),
              fontSize: 11 * Math.max(0.8, zoom),
            }}
            onClick={() => {
              commit();
              editor.addErColumn(table.id);
            }}
          >
            + Колонка
          </button>
        </div>
      ))}
      {connection &&
        cursor &&
        (() => {
          const table = layout.tables.find((t) => t.id === connection.table);
          const row = table?.columns.findIndex((c) => c.id === connection.column) ?? -1;
          if (!table || row < 0) return null;
          const x = table.box.x + table.box.width,
            y = table.box.y + (TABLE_HEADER + (row + 0.5) * TABLE_ROW) * zoom;
          return (
            <svg
              className="absolute inset-0 h-full w-full overflow-visible text-primary"
              aria-hidden
            >
              <path
                d={`M${x},${y} H${(x + cursor.x) / 2} V${cursor.y} H${cursor.x}`}
                stroke="currentColor"
                strokeWidth={2}
                fill="none"
                strokeDasharray="5 4"
              />
            </svg>
          );
        })()}
      {connection && (
        <div className="absolute bottom-20 left-1/2 -translate-x-1/2 rounded-lg border bg-card px-3 py-2 text-xs shadow-panel">
          Отпустите на колонке другой таблицы, чтобы создать внешний ключ
        </div>
      )}
    </section>
  );
}
