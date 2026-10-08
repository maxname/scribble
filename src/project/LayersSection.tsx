import {
  IconChevronDown,
  IconChevronRight,
  IconCircle,
  IconFrame,
  IconLine,
  IconSquare,
  IconTriangle,
} from "@tabler/icons-react";
import { cn } from "cn";
import { type MouseEvent, useEffect, useMemo, useState } from "react";
import { useActivePage } from "@/canvas/active-page";
import { observeNodes, readNodes, type StyledNode } from "@/canvas/doc";
import { layerRows, pageTree } from "@/canvas/layers";
import { Icon } from "@/components/icon";

const TYPE_ICONS: Record<StyledNode["type"], typeof IconSquare> = {
  rect: IconSquare,
  ellipse: IconCircle,
  triangle: IconTriangle,
  frame: IconFrame,
  line: IconLine,
};

// Re-renders on every change of the page document (the outline is derived
// from it on render, not copied).
function useDocVersion(): number {
  const doc = useActivePage((state) => state.doc);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!doc) {
      return;
    }
    setVersion((v) => v + 1);
    return observeNodes(doc, () => setVersion((v) => v + 1));
  }, [doc]);
  return version;
}

// «Структура страницы»: the open page's nodes by frame, topmost first.
// Click selects (Shift adds) and brings the node into view; hovering a row
// outlines its node on the canvas; frames fold.
export function LayersList() {
  const doc = useActivePage((state) => state.doc);
  const editor = useActivePage((state) => state.editor);
  const selectedIds = useActivePage((state) => state.selectedIds);
  const version = useDocVersion();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` marks document changes
  const rows = useMemo(() => {
    if (!doc) {
      return null;
    }
    const nodes = readNodes(doc);
    return layerRows(nodes, pageTree(nodes), collapsed);
  }, [doc, version, collapsed]);

  if (!rows) {
    return null;
  }
  if (rows.length === 0) {
    return <p className="px-1 py-1 text-[13px] text-muted-foreground">На странице пока пусто.</p>;
  }

  const selected = new Set(selectedIds);
  const toggleFold = (id: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  const pick = (event: MouseEvent, id: string) => {
    if (!editor) {
      return;
    }
    const ids = event.shiftKey
      ? selected.has(id)
        ? selectedIds.filter((other) => other !== id)
        : [...selectedIds, id]
      : [id];
    editor.selectIds(ids);
  };

  return (
    <ul
      aria-label="Структура страницы"
      className="flex flex-col gap-px"
      onMouseLeave={() => editor?.setHover(null)}
    >
      {rows.map((row) => {
        const active = selected.has(row.id);
        const foldable = row.count > 0;
        return (
          <li
            key={row.id}
            className={cn(
              "group/layer flex h-6.5 items-center gap-1.5 rounded-md pr-2 text-[12.5px]",
              active
                ? "bg-ring/12 font-medium text-foreground"
                : "text-sidebar-foreground hover:bg-sidebar-accent/60",
              row.type === "frame" && "font-medium",
            )}
            style={{ paddingLeft: 4 + row.depth * 14 }}
            onMouseEnter={() => editor?.setHover(row.id)}
          >
            <button
              type="button"
              tabIndex={foldable ? 0 : -1}
              aria-label={
                foldable ? (collapsed.has(row.id) ? "Развернуть" : "Свернуть") : undefined
              }
              aria-hidden={!foldable}
              disabled={!foldable}
              onClick={() => toggleFold(row.id)}
              className="flex w-3 shrink-0 justify-center text-muted-foreground outline-none focus-visible:text-foreground"
            >
              {foldable && (
                <Icon
                  icon={collapsed.has(row.id) ? IconChevronRight : IconChevronDown}
                  className="size-3"
                />
              )}
            </button>
            <button
              type="button"
              aria-pressed={active}
              onClick={(event) => pick(event, row.id)}
              className="flex min-w-0 flex-1 items-center gap-1.5 self-stretch text-left outline-none focus-visible:underline"
            >
              <Icon
                icon={TYPE_ICONS[row.type]}
                className={cn("size-3.5 shrink-0", active ? "text-ring" : "text-muted-foreground")}
              />
              <span className="truncate">{row.name}</span>
            </button>
            {row.count > 0 && (
              <span className="font-normal text-[11px] text-muted-foreground tabular-nums">
                {row.count}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
