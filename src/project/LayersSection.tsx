import {
  IconChevronDown,
  IconChevronRight,
  IconCircle,
  IconListNumbers,
  IconMessage2,
  IconNote,
  IconTriangle,
} from "@tabler/icons-react";
import { cn } from "cn";
import {
  Fragment,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type * as Y from "yjs";
import { useActivePage } from "@/canvas/active-page";
import { type ComponentIndex, resolveComponents } from "@/canvas/components";
import { observeNodes, readNodes } from "@/canvas/doc";
import {
  type DiagramRow,
  diagramRows,
  foldIdLives,
  isDiagram,
  type LayerRow,
  layerRows,
  pageTree,
  partFoldId,
  revealSelection,
  type ShownPart,
  shownParts,
} from "@/canvas/layers";
import { resolveRefs } from "@/canvas/refs";
import { useProjectComponents } from "@/canvas/use-components";
import {
  IconOutlineBlock,
  IconOutlineContainer,
  IconOutlineFrame,
  IconOutlineLine,
  IconOutlineMessage,
  IconOutlineMindmap,
  IconOutlineMindNode,
  IconOutlineParticipant,
  IconOutlineSequence,
  IconOutlineTable,
  IconOutlineText,
} from "@/components/custom-icons";
import { Icon } from "@/components/icon";
import { useOpenLayers, useOutline } from "./outline-store";

// The design's outline glyphs by row type (every block form is a block).
const TYPE_ICONS: Record<LayerRow["type"], typeof IconOutlineFrame> = {
  group: IconOutlineContainer,
  lines: IconOutlineLine,
  rect: IconOutlineBlock,
  ellipse: IconCircle,
  triangle: IconTriangle,
  shape: IconOutlineBlock,
  text: IconOutlineText,
  frame: IconOutlineFrame,
  line: IconOutlineLine,
  sticker: IconNote,
  steps: IconListNumbers,
  callout: IconMessage2,
  container: IconOutlineContainer,
  datamodel: IconOutlineTable,
  sequence: IconOutlineSequence,
  mindmap: IconOutlineMindmap,
  legend: IconOutlineBlock,
  stamp: IconOutlineBlock,
};

// The outline rows of the page document, derived from it on every change
// (not copied), but handed on only when they differ: moving a node changes
// nothing here, so a drag does not re-render the list. With the structure of
// each unfolded diagram (and the one being edited, `edited`), by its id.
function useLayerRows(
  doc: Y.Doc | null,
  open: ReadonlySet<string>,
  edited: string | null,
  components: ComponentIndex,
): { rows: LayerRow[]; parts: Record<string, DiagramRow[]> } | null {
  const [rows, setRows] = useState<{
    rows: LayerRow[];
    parts: Record<string, DiagramRow[]>;
    key: string;
  } | null>(null);
  useEffect(() => {
    if (!doc) {
      setRows(null);
      return;
    }
    const update = () => {
      const nodes = resolveRefs(resolveComponents(readNodes(doc), components));
      const next = layerRows(nodes, pageTree(nodes), open);
      const parts: Record<string, DiagramRow[]> = {};
      for (const row of next) {
        if (!isDiagram(row.type) || (row.id !== edited && !open.has(row.id))) continue;
        const node = nodes.find((candidate) => candidate.id === row.id);
        if (node) parts[row.id] = diagramRows(node, nodes);
      }
      const key = JSON.stringify([next, parts]);
      setRows((current) => (current?.key === key ? current : { rows: next, parts, key }));
    };
    update();
    return observeNodes(doc, update);
  }, [doc, open, edited, components]);
  return rows;
}

// What a part of a diagram's structure shows: its icon.
const partIcon = (part: DiagramRow) =>
  part.pick === null
    ? part.key === "relations"
      ? IconOutlineLine
      : IconOutlineContainer
    : "participant" in part.pick
      ? IconOutlineParticipant
      : "item" in part.pick
        ? IconOutlineMessage
        : "relation" in part.pick
          ? IconOutlineLine
          : "table" in part.pick
            ? IconOutlineBlock
            : IconOutlineMindNode;

// «Структура страницы»: the open page's nodes by frame, in reading order,
// each level's lines in one folder («Линии N», «Связи», «Пучок · Kafka»,
// lines named by their ends). Click selects (Shift adds) and brings the node
// into view (a folder: its lines); hovering a row outlines its node on the
// canvas; frames, groups, folders and diagrams fold — folded at first,
// remembered per page. Selecting on the canvas unfolds what holds the
// selection and scrolls its row into view. A diagram unfolds into its
// structure (shown while it is edited too); a click on a part enters the
// diagram and picks it. Instances of the project's components are named by
// their masters.
export function LayersList({ projectId }: { projectId: string }) {
  const components = useProjectComponents(projectId).index;
  const pageId = useActivePage((state) => state.pageId);
  const doc = useActivePage((state) => state.doc);
  const editor = useActivePage((state) => state.editor);
  const selectedIds = useActivePage((state) => state.selectedIds);
  const sheetPart = useActivePage((state) => state.sheetPart);
  const diagram = useActivePage((state) => state.diagram);
  const openIds = useOpenLayers(pageId);
  const setOpen = useOutline((state) => state.setOpen);
  const open = useMemo(() => new Set(openIds), [openIds]);
  const list = useRef<HTMLUListElement>(null);
  const scrollTo = useRef<string | null>(null);

  const layers = useLayerRows(doc, open, diagram?.id ?? null, components);
  const rows = layers?.rows;
  const parts = layers?.parts;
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
    // A sheet's legend or stamp: its frame unfolded, its row in view.
    const open = sheetPart && selectedIds[0] ? [...reveal.open, selectedIds[0]] : reveal.open;
    const current = useOutline.getState().open[pageId] ?? [];
    if (open.some((id) => !current.includes(id))) {
      setOpen(pageId, [...new Set([...current, ...open])]);
    }
    scrollTo.current = sheetPart ?? reveal.target;
  }, [selectionKey, sheetPart, doc, pageId]);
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
  // A group or a folder is highlighted when it is selected whole; what it
  // holds then isn't.
  const activeUnits = new Set(
    rows
      .filter((row) => row.members?.length && row.members.every((id) => selected.has(id)))
      .map((row) => row.id),
  );
  // The diagram being edited is not highlighted while a part of it is picked.
  const isActive = (row: LayerRow) =>
    row.frame
      ? row.id === sheetPart
      : !(row.id === diagram?.id && diagram.picked) &&
        !(sheetPart && row.id === selectedIds[0]) &&
        !row.groups.some((id) => activeUnits.has(id)) &&
        !(row.folder && activeUnits.has(row.folder)) &&
        (row.members ? activeUnits.has(row.id) : selected.has(row.id));
  const unfolded = (row: LayerRow) => open.has(row.id) || row.id === diagram?.id;
  const toggleFold = (id: string) => {
    if (!pageId || !doc) {
      return;
    }
    // Ids of deleted nodes, groups and parts are dropped along the way.
    const lives = foldIdLives(resolveRefs(readNodes(doc)));
    const kept = openIds.filter((other) => other !== id && lives(other));
    setOpen(pageId, open.has(id) ? kept : [...kept, id]);
  };
  const pick = (event: MouseEvent, row: LayerRow) => {
    if (!editor) {
      return;
    }
    const { id } = row;
    if (row.frame && (row.type === "legend" || row.type === "stamp")) {
      // A sheet's legend or stamp: picked on its own, as on the canvas.
      editor.selectSheetPart(row.frame, row.type);
      return;
    }
    if (row.type === "group") {
      // A group: the whole group (Shift adds its members to the selection).
      if (event.shiftKey) {
        editor.selectIds([...new Set([...selectedIds, ...(row.members ?? [])])]);
      } else {
        editor.selectGroup(id);
      }
      return;
    }
    if (row.type === "lines") {
      // A folder: its lines (Shift adds them).
      const lines = row.members ?? [];
      editor.selectIds(event.shiftKey ? [...new Set([...selectedIds, ...lines])] : lines);
      return;
    }
    const ids = event.shiftKey
      ? selected.has(id)
        ? selectedIds.filter((other) => other !== id)
        : [...selectedIds, id]
      : [id];
    editor.selectIds(ids);
  };
  // A part picked: the diagram is entered first when it is not being edited.
  const pickPart = (diagramId: string, part: DiagramRow) => {
    const target = part.pick;
    if (!editor || !target) return;
    if (diagram?.id !== diagramId) editor.enterDiagram(diagramId);
    if ("node" in target) editor.selectMind(target.node);
    else if ("table" in target) editor.pickEr(target.table);
    else if ("relation" in target) editor.pickErRelation(target.relation);
    else editor.selectSeq(target);
  };
  const partRows = (row: LayerRow) => {
    const all = parts?.[row.id];
    if (!all || !unfolded(row)) return null;
    const picked = diagram?.id === row.id ? diagram.picked : null;
    return shownParts(all, (key) => open.has(partFoldId(row.id, key)), picked).map(
      (part: ShownPart) => {
        const key = partFoldId(row.id, part.key);
        const active = part.pick !== null && part.key === picked;
        const icon = partIcon(part);
        return (
          <OutlineRow
            key={key}
            layer={key}
            depth={row.depth + 1 + part.depth}
            active={active}
            fold={
              part.foldable
                ? { open: part.unfolded, toggle: () => toggleFold(key), name: part.name }
                : null
            }
            count={part.count}
          >
            <button
              type="button"
              aria-pressed={part.pick ? active : undefined}
              onClick={() => (part.pick ? pickPart(row.id, part) : toggleFold(key))}
              onDoubleClick={() => {
                if (!editor || !part.pick) return;
                pickPart(row.id, part);
                if ("node" in part.pick) editor.startMindEdit(part.pick.node);
                else if ("participant" in part.pick)
                  editor.startSeqLabel("participant", part.pick.participant);
                else if ("item" in part.pick) editor.startSeqLabel("message", part.pick.item);
              }}
              className="flex min-w-0 flex-1 items-center gap-1.5 self-stretch text-left outline-none focus-visible:underline"
            >
              <Icon
                icon={icon}
                className={cn(
                  "mr-px size-[13px] shrink-0",
                  active ? "text-ring" : "text-muted-foreground",
                )}
              />
              <span className="truncate">{part.name}</span>
            </button>
          </OutlineRow>
        );
      },
    );
  };

  return (
    <ul
      ref={list}
      aria-label="Структура страницы"
      className="flex flex-col gap-px"
      onMouseLeave={() => editor?.setHover(null)}
    >
      {rows.map((row) => {
        const active = isActive(row);
        const isOpen = unfolded(row);
        // A diagram counts its parts only while folded (they show otherwise).
        const count = isDiagram(row.type) && isOpen ? 0 : row.count;
        return (
          <Fragment key={row.id}>
            <OutlineRow
              layer={row.id}
              kind={row.type}
              depth={row.depth}
              active={active}
              strong={row.type === "frame" && row.depth === 0}
              fold={
                row.foldable
                  ? { open: isOpen, toggle: () => toggleFold(row.id), name: row.name }
                  : null
              }
              count={count}
              onHover={() => editor?.setHover(row.type === "lines" || row.frame ? null : row.id)}
            >
              <button
                type="button"
                aria-pressed={active}
                onClick={(event) => pick(event, row)}
                onDoubleClick={() => {
                  if (row.type !== "group" && row.type !== "lines" && !row.frame) {
                    editor?.editNode(row.id);
                  }
                }}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    row.type !== "group" &&
                    row.type !== "lines" &&
                    !row.frame
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    editor?.editNode(row.id);
                  }
                }}
                className="flex min-w-0 flex-1 items-center gap-1.5 self-stretch text-left outline-none focus-visible:underline"
              >
                <Icon
                  icon={TYPE_ICONS[row.type]}
                  className={cn(
                    "mr-px size-[13px] shrink-0",
                    active ? "text-ring" : "text-muted-foreground",
                  )}
                />

                <span className="truncate">{row.name}</span>
              </button>
            </OutlineRow>
            {partRows(row)}
          </Fragment>
        );
      })}
    </ul>
  );
}

// One 26px row of the outline (the design's): indented 14px a level after
// 20px, the fold chevron in a 12px slot, the content, its count on the right.
function OutlineRow({
  layer,
  kind,
  depth,
  active,
  strong = false,
  fold,
  count,
  onHover,
  children,
}: {
  layer: string;
  // The row's type (tests find folders of lines by it).
  kind?: string;
  depth: number;
  active: boolean;
  strong?: boolean;
  fold: { open: boolean; toggle(): void; name: string } | null;
  count: number;
  onHover?(): void;
  children: ReactNode;
}) {
  return (
    <li
      data-layer={layer}
      data-kind={kind}
      className={cn(
        "flex h-6.5 items-center gap-1.5 rounded-[6px] pr-2 text-[12.5px]",
        active
          ? "bg-ring/12 font-medium text-foreground"
          : "text-sidebar-foreground hover:bg-sidebar-accent/60",
        strong && "font-medium text-foreground",
      )}
      style={{ paddingLeft: 20 + depth * 14 }}
      onMouseEnter={onHover}
    >
      <button
        type="button"
        tabIndex={fold ? 0 : -1}
        aria-label={fold ? (fold.open ? "Свернуть" : "Развернуть") : undefined}
        title={fold ? fold.name : undefined}
        aria-expanded={fold ? fold.open : undefined}
        aria-hidden={!fold}
        disabled={!fold}
        onClick={fold?.toggle}
        className="flex w-3 shrink-0 justify-center text-muted-foreground outline-none focus-visible:text-foreground"
      >
        {fold && (
          <Icon
            icon={fold.open ? IconChevronDown : IconChevronRight}
            className="size-3"
            stroke={2.25}
          />
        )}
      </button>
      {children}
      {count > 0 && (
        <span className="font-normal text-[11px] text-muted-foreground tabular-nums">{count}</span>
      )}
    </li>
  );
}
