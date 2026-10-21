import {
  IconArrowRight,
  IconArrowsLeftRight,
  IconBinaryTree2,
  IconCategory,
  IconChevronDown,
  IconChevronRight,
  IconCircle,
  IconContainer,
  IconFrame,
  IconLine,
  IconListNumbers,
  IconMessage2,
  IconNote,
  IconPoint,
  IconSquare,
  IconTableColumn,
  IconTriangle,
  IconUser,
} from "@tabler/icons-react";
import { cn } from "cn";
import { Fragment, type MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import type * as Y from "yjs";
import { useActivePage } from "@/canvas/active-page";
import { type ComponentIndex, resolveComponents } from "@/canvas/components";
import { observeNodes, readNodes, type StyledNode } from "@/canvas/doc";
import { chainOf } from "@/canvas/groups";
import {
  type DiagramRow,
  diagramRows,
  type LayerRow,
  layerRows,
  pageTree,
  revealSelection,
} from "@/canvas/layers";
import { resolveRefs } from "@/canvas/refs";
import { ShapeGlyph } from "@/canvas/ShapeGlyph";
import { useProjectComponents } from "@/canvas/use-components";
import { IconGroup } from "@/components/custom-icons";
import { Icon } from "@/components/icon";
import { useOpenLayers, useOutline } from "./outline-store";

const TYPE_ICONS: Record<StyledNode["type"] | "group", typeof IconSquare> = {
  group: IconGroup,
  rect: IconSquare,
  ellipse: IconCircle,
  triangle: IconTriangle,
  shape: IconCategory,
  frame: IconFrame,
  line: IconLine,
  sticker: IconNote,
  steps: IconListNumbers,
  callout: IconMessage2,
  container: IconContainer,
  datamodel: IconTableColumn,
  sequence: IconArrowsLeftRight,
  mindmap: IconBinaryTree2,
};

// The outline rows of the page document, derived from it on every change
// (not copied), but handed on only when they differ: moving a node changes
// nothing here, so a drag does not re-render the list. With the structure of
// the diagram being edited (`diagram`), shown under its row.
function useLayerRows(
  doc: Y.Doc | null,
  open: ReadonlySet<string>,
  diagram: string | null,
  components: ComponentIndex,
): { rows: LayerRow[]; parts: DiagramRow[] } | null {
  const [rows, setRows] = useState<{ rows: LayerRow[]; parts: DiagramRow[]; key: string } | null>(
    null,
  );
  useEffect(() => {
    if (!doc) {
      setRows(null);
      return;
    }
    const update = () => {
      const nodes = resolveRefs(resolveComponents(readNodes(doc), components));
      const next = layerRows(nodes, pageTree(nodes), open);
      const edited = diagram ? nodes.find((node) => node.id === diagram) : undefined;
      const parts = edited ? diagramRows(edited, nodes) : [];
      const key = JSON.stringify([next, parts]);
      setRows((current) => (current?.key === key ? current : { rows: next, parts, key }));
    };
    update();
    return observeNodes(doc, update);
  }, [doc, open, diagram, components]);
  return rows;
}

// What a part of a diagram's structure shows: its icon.
const partIcon = (part: DiagramRow) =>
  part.pick === null
    ? null
    : "participant" in part.pick
      ? IconUser
      : "item" in part.pick || "relation" in part.pick
        ? IconArrowRight
        : "table" in part.pick
          ? IconTableColumn
          : IconPoint;

// «Структура страницы»: the open page's nodes by frame, topmost first.
// Click selects (Shift adds) and brings the node into view; hovering a row
// outlines its node on the canvas; frames and groups fold — folded at first,
// remembered per page. Selecting on the canvas unfolds what holds the
// selection and scrolls its row into view. A diagram is one row, but while
// it is edited its structure shows under it (a click picks a part).
// Instances of the project's components are named by their masters.
export function LayersList({ projectId }: { projectId: string }) {
  const components = useProjectComponents(projectId).index;
  const pageId = useActivePage((state) => state.pageId);
  const doc = useActivePage((state) => state.doc);
  const editor = useActivePage((state) => state.editor);
  const selectedIds = useActivePage((state) => state.selectedIds);
  const diagram = useActivePage((state) => state.diagram);
  const openIds = useOpenLayers(pageId);
  const setOpen = useOutline((state) => state.setOpen);
  const open = useMemo(() => new Set(openIds), [openIds]);
  const list = useRef<HTMLUListElement>(null);
  const scrollTo = useRef<string | null>(null);

  const layers = useLayerRows(doc, open, diagram?.id ?? null, components);
  const rows = layers?.rows;
  const parts = layers?.parts ?? [];
  // What is picked in the diagram being edited: its row in view (once it is
  // there: a new part's row comes with the next rows).
  const pickedPart = diagram?.picked ? `${diagram.id}:${diagram.picked}` : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: also when the parts change
  useEffect(() => {
    if (!pickedPart) return;
    list.current
      ?.querySelector(`[data-layer="${CSS.escape(pickedPart)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [pickedPart, parts]);

  // A new selection: unfold what holds it (kept unfolded), then scroll to it.
  const selectionKey = selectedIds.join(" ");
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the selection changes
  useEffect(() => {
    if (!doc || !pageId || selectedIds.length === 0) {
      return;
    }
    const nodes = resolveRefs(readNodes(doc));
    const reveal = revealSelection(nodes, pageTree(nodes), selectedIds);
    const current = useOutline.getState().open[pageId] ?? [];
    if (reveal.open.some((id) => !current.includes(id))) {
      setOpen(pageId, [...new Set([...current, ...reveal.open])]);
    }
    scrollTo.current = reveal.target;
  }, [selectionKey, doc, pageId]);
  useEffect(() => {
    const target = scrollTo.current;
    if (!target || !rows) {
      return;
    }
    scrollTo.current = null;
    list.current
      ?.querySelector(`[data-layer="${CSS.escape(target)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [rows]);

  if (!rows) {
    return null;
  }
  if (rows.length === 0) {
    return <p className="px-1 py-1 text-[13px] text-muted-foreground">На странице пока пусто.</p>;
  }

  const selected = new Set(selectedIds);
  // A group is highlighted when it is selected whole; its members then aren't.
  const activeGroups = new Set(
    rows.filter((row) => row.members?.every((id) => selected.has(id))).map((row) => row.id),
  );
  const isActive = (row: LayerRow) =>
    !row.groups.some((id) => activeGroups.has(id)) &&
    (row.type === "group" ? activeGroups.has(row.id) : selected.has(row.id));
  const toggleFold = (id: string) => {
    if (!pageId || !doc) {
      return;
    }
    // Ids of deleted nodes and groups are dropped along the way.
    const nodes = resolveRefs(readNodes(doc));
    const exist = new Set(nodes.flatMap((node) => [node.id, ...chainOf(node).map((g) => g.id)]));
    const kept = openIds.filter((other) => other !== id && exist.has(other));
    setOpen(pageId, open.has(id) ? kept : [...kept, id]);
  };
  const pick = (event: MouseEvent, row: LayerRow) => {
    if (!editor) {
      return;
    }
    const { id } = row;
    if (row.members) {
      // A group: the whole group (Shift adds its members to the selection).
      if (event.shiftKey) {
        editor.selectIds([...new Set([...selectedIds, ...row.members])]);
      } else {
        editor.selectGroup(id);
      }
      return;
    }
    const ids = event.shiftKey
      ? selected.has(id)
        ? selectedIds.filter((other) => other !== id)
        : [...selectedIds, id]
      : [id];
    editor.selectIds(ids);
  };
  const pickPart = (part: DiagramRow) => {
    const target = part.pick;
    if (!editor || !target) return;
    if ("node" in target) editor.selectMind(target.node);
    else if ("table" in target) editor.pickEr(target.table);
    else if ("relation" in target) editor.pickErRelation(target.relation);
    else editor.selectSeq(target);
  };
  const partRows = (row: LayerRow) =>
    row.id === diagram?.id
      ? parts.map((part) => {
          const key = `${row.id}:${part.key}`;
          const active = part.pick !== null && part.key === diagram.picked;
          const icon = partIcon(part);
          return (
            <li
              key={key}
              data-layer={key}
              className={cn(
                "flex h-6.5 items-center gap-1.5 rounded-md pr-2 text-[12.5px]",
                active
                  ? "bg-ring/12 font-medium text-foreground"
                  : "text-sidebar-foreground hover:bg-sidebar-accent/60",
              )}
              style={{ paddingLeft: 20 + (row.depth + 1 + part.depth) * 14 }}
            >
              <span aria-hidden className="w-3 shrink-0" />
              {part.pick ? (
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => pickPart(part)}
                  onDoubleClick={() => {
                    pickPart(part);
                    if (!editor || !part.pick) return;
                    if ("node" in part.pick) editor.startMindEdit(part.pick.node);
                    else if ("participant" in part.pick)
                      editor.startSeqLabel("participant", part.pick.participant);
                    else if ("item" in part.pick) editor.startSeqLabel("message", part.pick.item);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-1.5 self-stretch text-left outline-none focus-visible:underline"
                >
                  {icon && (
                    <Icon
                      icon={icon}
                      className={cn(
                        "size-3.5 shrink-0",
                        active ? "text-ring" : "text-muted-foreground",
                      )}
                    />
                  )}
                  <span className="truncate">{part.name}</span>
                </button>
              ) : (
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{part.name}</span>
              )}
              {part.count > 0 && (
                <span className="font-normal text-[11px] text-muted-foreground tabular-nums">
                  {part.count}
                </span>
              )}
            </li>
          );
        })
      : null;

  return (
    <ul
      ref={list}
      aria-label="Структура страницы"
      className="flex flex-col gap-px"
      onMouseLeave={() => editor?.setHover(null)}
    >
      {rows.map((row) => {
        const active = isActive(row);
        const foldable = row.count > 0;
        return (
          <Fragment key={row.id}>
            <li
              data-layer={row.id}
              className={cn(
                "group/layer flex h-6.5 items-center gap-1.5 rounded-md pr-2 text-[12.5px]",
                active
                  ? "bg-ring/12 font-medium text-foreground"
                  : "text-sidebar-foreground hover:bg-sidebar-accent/60",
                row.type === "frame" && "font-medium",
              )}
              style={{ paddingLeft: 20 + row.depth * 14 }}
              onMouseEnter={() => editor?.setHover(row.id)}
            >
              <button
                type="button"
                tabIndex={foldable ? 0 : -1}
                aria-label={foldable ? (open.has(row.id) ? "Свернуть" : "Развернуть") : undefined}
                aria-hidden={!foldable}
                disabled={!foldable}
                onClick={() => toggleFold(row.id)}
                className="flex w-3 shrink-0 justify-center text-muted-foreground outline-none focus-visible:text-foreground"
              >
                {foldable && (
                  <Icon
                    icon={open.has(row.id) ? IconChevronDown : IconChevronRight}
                    className="size-3"
                  />
                )}
              </button>
              <button
                type="button"
                aria-pressed={active}
                onClick={(event) => pick(event, row)}
                onDoubleClick={() => {
                  if (row.type !== "group") editor?.editNode(row.id);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && row.type !== "group") {
                    event.preventDefault();
                    event.stopPropagation();
                    editor?.editNode(row.id);
                  }
                }}
                className="flex min-w-0 flex-1 items-center gap-1.5 self-stretch text-left outline-none focus-visible:underline"
              >
                {row.kind ? (
                  <ShapeGlyph
                    id={row.kind}
                    width={14}
                    height={14}
                    mono
                    className={active ? "text-ring" : "text-muted-foreground"}
                  />
                ) : (
                  <Icon
                    icon={TYPE_ICONS[row.type]}
                    className={cn(
                      "size-3.5 shrink-0",
                      active ? "text-ring" : "text-muted-foreground",
                    )}
                  />
                )}
                <span className="truncate">{row.name}</span>
              </button>
              {row.count > 0 && (
                <span className="font-normal text-[11px] text-muted-foreground tabular-nums">
                  {row.count}
                </span>
              )}
            </li>
            {partRows(row)}
          </Fragment>
        );
      })}
    </ul>
  );
}
