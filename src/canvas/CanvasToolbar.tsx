import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconArrowRight,
  IconArrowsLeftRight,
  IconBinaryTree2,
  IconBracketsContain,
  IconCircle,
  IconCirclePlus,
  IconDots,
  IconFrame,
  IconLine,
  IconNote,
  IconNotes,
  IconPhotoDown,
  IconPointer,
  IconSquare,
  IconTableColumn,
  IconTriangle,
  IconUserPlus,
  IconZoomIn,
  IconZoomOut,
  IconZoomReset,
} from "@tabler/icons-react";
import { Fragment, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { DiagramKind } from "./diagram";
// Type-only: the editor (and Pixi.js) load lazily in their own chunk.
import type { CanvasEditor, EditorState, Tool } from "./editor";
import { useExportPrefs } from "./export-prefs";
import type { Box } from "./geometry";
import { MIND_LAYOUT_INFO, MIND_LAYOUTS } from "./mindmap";
import { PngExportForm } from "./PngExport";
import { ShapeGlyph } from "./ShapeGlyph";
import { LastShapeButton, ShapeLibraryButton } from "./ShapeLibrary";
import { shapeInfo } from "./shapes";
import {
  fitToolbar,
  reachesCorner,
  TOOLBAR_GUTTER,
  TOOLBAR_METRICS,
  type ToolbarSlot,
  toolbarWidth,
} from "./toolbar-fit";

interface ToolInfo {
  tool: Tool;
  label: string;
  shortcut: string;
  icon: typeof IconPointer;
  // The lower, the sooner it goes to «⋯» on a narrow canvas.
  priority: number;
}

const NEVER = Number.POSITIVE_INFINITY;

const TOOLS: ToolInfo[] = [
  { tool: "select", label: "Выделение", shortcut: "V", icon: IconPointer, priority: NEVER },
  { tool: "frame", label: "Фрейм", shortcut: "F", icon: IconFrame, priority: 63 },
  { tool: "rect", label: "Прямоугольник", shortcut: "R", icon: IconSquare, priority: 66 },
  { tool: "ellipse", label: "Эллипс", shortcut: "O", icon: IconCircle, priority: 62 },
  { tool: "triangle", label: "Треугольник", shortcut: "T", icon: IconTriangle, priority: 61 },
  { tool: "line", label: "Линия", shortcut: "L", icon: IconLine, priority: 65 },
  { tool: "sticker", label: "Стикер", shortcut: "S", icon: IconNote, priority: 60 },
];

// What «⋯» puts on the page (until the insert palette): a diagram with its
// starter content or a table, where there is room (editor.ts `insertPlace`).
const INSERTS: {
  id: "sequence" | "mindmap" | "table";
  label: string;
  icon: typeof IconPointer;
  run(editor: CanvasEditor): void;
}[] = [
  {
    id: "sequence",
    label: "Последовательность",
    icon: IconArrowsLeftRight,
    run: (e) => e.insertDiagram("sequence"),
  },
  {
    id: "mindmap",
    label: "Карта мыслей",
    icon: IconBinaryTree2,
    run: (e) => e.insertDiagram("mindmap"),
  },
  { id: "table", label: "Таблица", icon: IconTableColumn, run: (e) => e.insertTable() },
];

// Inside a diagram (its edit mode) its own tools, with their words, instead
// of the shapes: they act on the diagram being edited.
interface DiagramAction {
  id: string;
  label: string;
  shortcut: string;
  icon: typeof IconPointer;
  priority: number;
  run(editor: CanvasEditor): void;
}

const DIAGRAM_ACTIONS: Record<DiagramKind, DiagramAction[]> = {
  sequence: [
    {
      id: "seq:participant",
      label: "Участник",
      shortcut: "P",
      icon: IconUserPlus,
      priority: 66,
      run: (e) => e.addParticipant(),
    },
    {
      id: "seq:message",
      label: "Сообщение",
      shortcut: "M",
      icon: IconArrowRight,
      priority: 66,
      run: (e) => e.addSeqMessage(),
    },
    {
      id: "seq:fragment",
      label: "Фрагмент",
      shortcut: "G",
      icon: IconBracketsContain,
      priority: 62,
      run: (e) => e.wrapSeq("alt"),
    },
    {
      id: "seq:note",
      label: "Заметка",
      shortcut: "N",
      icon: IconNotes,
      priority: 61,
      run: (e) => e.addSeqNote(),
    },
  ],
  mindmap: [
    {
      id: "mind:node",
      label: "Узел",
      shortcut: "Tab",
      icon: IconCirclePlus,
      priority: 66,
      run: (e) => e.addMindChild(),
    },
  ],
};

const DIAGRAM_TOOLS: ToolInfo[] = TOOLS.filter(
  (tool) => tool.tool === "select" || tool.tool === "sticker",
);

const ZOOM_STEP = 1.25;

// Widths before a control was ever on screen (px): tools are toggles (36),
// the other icons buttons (32).
const GUESS: Record<string, number> = { zoom: 48, png: 68 };
const guess = (id: string) => GUESS[id] ?? (id.startsWith("tool:") ? 36 : 32);

// The agent's bubble in the canvas' bottom-right corner (right-4, 42 px) and
// some air.
const BUBBLE_CORNER = 16 + 42 + 8;

const PRESSED =
  "aria-pressed:bg-primary/13 aria-pressed:text-primary hover:aria-pressed:bg-primary/13 hover:aria-pressed:text-primary";

// The canvas' floating bottom toolbar. It measures the room it has and its
// controls, and moves what does not fit to «⋯» (toolbar-fit.ts); it tells
// whether it reaches the bottom-right corner (`onCorner`), where the agent's
// bubble then moves up.
export function CanvasToolbar({
  editor,
  state,
  locked,
  viewOnly = false,
  canExport,
  exportWhat,
  measureExport,
  libraryOpen,
  onLibraryOpenChange,
  onSavePng,
  onCorner,
}: {
  editor(): CanvasEditor | null;
  state: EditorState;
  locked: boolean;
  // A viewer's page: the editing controls (disabled) go to «⋯» first, so
  // zoom and «PNG» stay.
  viewOnly?: boolean;
  // PNG export works once the page is synced (viewers too).
  canExport: boolean;
  // What «PNG» saves («Вся страница», «Фрейм «PROD»»…) and how big it is
  // drawn (world px; null: nothing).
  exportWhat: string;
  measureExport(): Promise<Box | null>;
  libraryOpen: boolean;
  onLibraryOpenChange(open: boolean): void;
  // Saves at the remembered scale (export-prefs.ts).
  onSavePng(): void;
  onCorner?(taken: boolean): void;
}) {
  // «PNG»: its scale and size, then «Сохранить».
  const [exportOpen, setExportOpen] = useState(false);
  const [structureMenu, setStructureMenu] = useState(false);
  const scale = useExportPrefs((prefs) => prefs.scale);
  const setScale = useExportPrefs((prefs) => prefs.setScale);
  const bar = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);

  // Inside a diagram: its own tools (with their words), the pointer and the
  // sticker; else the shapes and «⋯» with the inserts.
  const diagram = state.diagram?.kind ?? null;
  const tools = diagram ? DIAGRAM_TOOLS : TOOLS;
  const actions = diagram ? DIAGRAM_ACTIONS[diagram] : [];
  const toolValue = state.tool;

  // What the bar holds, in its order; the active tool always stays. On a
  // viewer's page the editing controls rank below zoom (their order kept).
  const editing = (priority: number) => (viewOnly ? priority / 100 : priority);
  const toolSlot = (t: ToolInfo): ToolbarSlot => ({
    id: `tool:${t.tool}`,
    group: "tools",
    priority: t.tool === toolValue ? NEVER : editing(t.priority),
  });
  const slots: ToolbarSlot[] = diagram
    ? [
        ...tools.filter((t) => t.tool === "select").map(toolSlot),
        ...actions.map((action) => ({
          id: action.id,
          group: "tools",
          priority: editing(action.priority),
        })),
        ...(diagram === "mindmap"
          ? [{ id: "mind:layout", group: "tools", priority: editing(61) }]
          : []),
        ...tools.filter((t) => t.tool !== "select").map(toolSlot),
      ]
    : [
        ...tools.map(toolSlot),
        { id: "library", group: "shapes", priority: editing(50) },
        {
          id: "last",
          group: "shapes",
          priority: state.tool === "shape" && toolValue === "shape" ? NEVER : editing(40),
        },
      ];
  slots.push(
    { id: "undo", group: "history", unit: "history", priority: editing(20) },
    { id: "redo", group: "history", unit: "history", priority: editing(20) },
    { id: "zoom-out", group: "zoom", unit: "zoom", priority: 10 },
    { id: "zoom", group: "zoom", unit: "zoom", priority: 10 },
    { id: "zoom-in", group: "zoom", unit: "zoom", priority: 10 },
    { id: "png", group: "export", priority: 30 },
  );

  // Measured widths of the controls (by slot), and the room (the canvas').
  const widths = useRef(new Map<string, number>());
  const [, setMeasured] = useState(0);
  const [room, setRoom] = useState<number | null>(null);
  const widthOf = (id: string) => widths.current.get(id) ?? guess(id);
  const available = room === null ? Number.POSITIVE_INFINITY : room - 2 * TOOLBAR_GUTTER;
  // «⋯» is there anyway on the canvas: it holds the inserts.
  const inserts = diagram ? [] : INSERTS;
  const menu = inserts.length > 0;
  const hidden = fitToolbar(slots, widthOf, available, TOOLBAR_METRICS, menu);
  const shown = (id: string) => !hidden.has(id);

  // After every render: the widths of the controls on screen (a new one, or
  // «100%» turning into «1000%», asks for a new fit before it is painted).
  useLayoutEffect(() => {
    let changed = false;
    for (const element of bar.current?.querySelectorAll<HTMLElement>("[data-toolbar-slot]") ?? []) {
      const id = element.dataset.toolbarSlot ?? "";
      const width = element.getBoundingClientRect().width;
      if (Math.abs((widths.current.get(id) ?? -1) - width) > 0.5) {
        widths.current.set(id, width);
        changed = true;
      }
    }
    if (changed) setMeasured((n) => n + 1);
  });
  useLayoutEffect(() => {
    const area = bar.current?.parentElement;
    if (!area) return;
    const measure = () => setRoom(area.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => observer.disconnect();
  }, []);

  const corner =
    room !== null &&
    reachesCorner(room, toolbarWidth(slots, widthOf, hidden, TOOLBAR_METRICS, menu), BUBBLE_CORNER);
  useEffect(() => {
    onCorner?.(corner);
  }, [corner, onCorner]);

  const run = (action: (e: CanvasEditor) => void) => () => {
    const target = editor();
    if (target) action(target);
  };
  const separator = (
    <Separator orientation="vertical" className="mx-1 h-5 data-vertical:self-center" />
  );
  const groups = ["tools", "shapes", "history", "zoom", "export"].filter((group) =>
    slots.some((slot) => slot.group === group && shown(slot.id)),
  );
  const between = (group: string) => (groups.indexOf(group) > 0 ? separator : null);

  const toolItem = ({ tool, label, shortcut, icon }: ToolInfo) => (
    <Tooltip key={tool}>
      <TooltipTrigger
        render={
          <ToggleGroupItem
            value={tool}
            aria-label={label}
            data-toolbar-slot={`tool:${tool}`}
            className={PRESSED}
            disabled={locked && tool !== "select"}
          />
        }
      >
        <Icon icon={icon} />
      </TooltipTrigger>
      <TooltipContent side="top">
        {label} <Kbd>{shortcut}</Kbd>
      </TooltipContent>
    </Tooltip>
  );

  const iconButton = (
    id: string,
    label: string,
    icon: typeof IconPointer,
    onClick: () => void,
    tip: ReactNode,
    disabled = false,
  ) => (
    <Tooltip key={id}>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={label}
            data-toolbar-slot={id}
            disabled={disabled}
            onClick={onClick}
          />
        }
      >
        <Icon icon={icon} />
      </TooltipTrigger>
      <TooltipContent side="top">{tip}</TooltipContent>
    </Tooltip>
  );

  // «⋯»: what did not fit, in the bar's order and groups.
  const menuGroups = groupsOf(slots.filter((slot) => hidden.has(slot.id)));
  const menuItem = (id: string): ReactNode => {
    const action = actions.find((a) => a.id === id);
    if (action) {
      return (
        <DropdownMenuItem key={id} disabled={locked} onClick={run(action.run)}>
          <Icon icon={action.icon} />
          {action.label}
          <DropdownMenuShortcut>{action.shortcut}</DropdownMenuShortcut>
        </DropdownMenuItem>
      );
    }
    if (id === "mind:layout") {
      return (
        <DropdownMenuSub key={id}>
          <DropdownMenuSubTrigger disabled={locked}>
            <Icon icon={IconBinaryTree2} />
            Структура ветки
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {MIND_LAYOUTS.map((layout) => (
              <DropdownMenuItem key={layout} onClick={() => editor()?.setMindLayout(layout)}>
                {MIND_LAYOUT_INFO[layout].name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      );
    }
    const tool = tools.find((t) => `tool:${t.tool}` === id);
    if (tool) {
      return (
        <DropdownMenuItem
          key={id}
          disabled={locked && tool.tool !== "select"}
          onClick={() => editor()?.setTool(tool.tool)}
        >
          <Icon icon={tool.icon} />
          {tool.label}
          <DropdownMenuShortcut>{tool.shortcut}</DropdownMenuShortcut>
        </DropdownMenuItem>
      );
    }
    switch (id) {
      case "library":
        return (
          <DropdownMenuItem key={id} disabled={locked} onClick={() => onLibraryOpenChange(true)}>
            <Icon icon={IconSquare} />
            Фигуры…
            <DropdownMenuShortcut>⇧A</DropdownMenuShortcut>
          </DropdownMenuItem>
        );
      case "last":
        return (
          <DropdownMenuItem
            key={id}
            disabled={locked}
            onClick={() => editor()?.setTool("shape", state.shapeKind)}
          >
            <ShapeGlyph id={state.shapeKind} width={20} height={14} mono />
            Последняя: {shapeInfo(state.shapeKind).name}
          </DropdownMenuItem>
        );
      case "undo":
        return (
          <DropdownMenuItem
            key={id}
            disabled={locked || !state.canUndo}
            onClick={() => editor()?.undo()}
          >
            <Icon icon={IconArrowBackUp} />
            Отменить
            <DropdownMenuShortcut>⌘Z</DropdownMenuShortcut>
          </DropdownMenuItem>
        );
      case "redo":
        return (
          <DropdownMenuItem
            key={id}
            disabled={locked || !state.canRedo}
            onClick={() => editor()?.redo()}
          >
            <Icon icon={IconArrowForwardUp} />
            Повторить
            <DropdownMenuShortcut>⇧⌘Z</DropdownMenuShortcut>
          </DropdownMenuItem>
        );
      case "zoom-out":
        return (
          <DropdownMenuItem
            key={id}
            closeOnClick={false}
            onClick={() => editor()?.zoomBy(1 / ZOOM_STEP)}
          >
            <Icon icon={IconZoomOut} />
            Отдалить
          </DropdownMenuItem>
        );
      case "zoom":
        return (
          <DropdownMenuItem key={id} onClick={() => editor()?.resetZoom()}>
            <Icon icon={IconZoomReset} />
            Сбросить до 100%
            <DropdownMenuShortcut className="tracking-normal">
              {Math.round(state.zoom * 100)}%
            </DropdownMenuShortcut>
          </DropdownMenuItem>
        );
      case "zoom-in":
        return (
          <DropdownMenuItem
            key={id}
            closeOnClick={false}
            onClick={() => editor()?.zoomBy(ZOOM_STEP)}
          >
            <Icon icon={IconZoomIn} />
            Приблизить
          </DropdownMenuItem>
        );
      case "png":
        return (
          <DropdownMenuItem key={id} disabled={!canExport} onClick={() => setExportOpen(true)}>
            <Icon icon={IconPhotoDown} />
            Сохранить в PNG…
            <DropdownMenuShortcut>⇧⌘E</DropdownMenuShortcut>
          </DropdownMenuItem>
        );
      default:
        return null;
    }
  };

  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label="Панель холста"
      className="absolute bottom-4 left-1/2 flex w-max -translate-x-1/2 items-center gap-0.5 rounded-[12px] border bg-card p-1 text-secondary-foreground shadow-toolbar [&_button]:rounded-lg [&_button:disabled]:text-input [&_button:disabled]:opacity-100"
    >
      <ToggleGroup
        aria-label="Инструменты"
        spacing={0.5}
        value={[toolValue]}
        onValueChange={(value: string[]) => {
          const picked = value[0];
          if (picked) {
            editor()?.setTool(picked as Tool);
          }
        }}
      >
        {tools
          .filter((t) => (!diagram || t.tool === "select") && shown(`tool:${t.tool}`))
          .map(toolItem)}
      </ToggleGroup>
      {actions
        .filter((action) => shown(action.id))
        .map((action) => (
          <Tooltip key={action.id}>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  data-toolbar-slot={action.id}
                  className="gap-1.5 px-2 font-normal text-[13px]"
                  disabled={locked}
                  onClick={run(action.run)}
                />
              }
            >
              <Icon icon={action.icon} data-icon="inline-start" />
              {action.label}
            </TooltipTrigger>
            <TooltipContent side="top">
              {action.label} <Kbd>{action.shortcut}</Kbd>
            </TooltipContent>
          </Tooltip>
        ))}
      {diagram === "mindmap" && shown("mind:layout") && (
        <Popover open={structureMenu} onOpenChange={setStructureMenu}>
          <Tooltip>
            <TooltipTrigger
              render={
                <PopoverTrigger
                  render={
                    <Button
                      variant="ghost"
                      data-toolbar-slot="mind:layout"
                      className="gap-1.5 px-2 font-normal text-[13px] aria-expanded:bg-muted"
                      disabled={locked}
                    />
                  }
                />
              }
            >
              <Icon icon={IconBinaryTree2} data-icon="inline-start" />
              Структура ветки
            </TooltipTrigger>
            <TooltipContent side="top">Для выбранной ветки, иначе для всей карты</TooltipContent>
          </Tooltip>
          <PopoverContent side="top" sideOffset={10} className="w-64 gap-0 p-1.5">
            {MIND_LAYOUTS.map((layout) => (
              <button
                key={layout}
                type="button"
                className="flex w-full flex-col items-start rounded-md px-2.5 py-1.5 text-left hover:bg-muted"
                onClick={() => {
                  editor()?.setMindLayout(layout);
                  setStructureMenu(false);
                }}
              >
                <span className="font-medium text-sm">{MIND_LAYOUT_INFO[layout].name}</span>
                <span className="text-muted-foreground text-xs">
                  {MIND_LAYOUT_INFO[layout].hint}
                </span>
              </button>
            ))}
          </PopoverContent>
        </Popover>
      )}
      {/* Inside a diagram the sticker comes after its tools, with its word. */}
      {diagram &&
        tools
          .filter((t) => t.tool !== "select" && shown(`tool:${t.tool}`))
          .map(({ tool, label, shortcut, icon }) => (
            <Tooltip key={tool}>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    aria-pressed={state.tool === tool}
                    data-toolbar-slot={`tool:${tool}`}
                    className={`gap-1.5 px-2 font-normal text-[13px] ${PRESSED}`}
                    disabled={locked}
                    onClick={() => editor()?.setTool(state.tool === tool ? "select" : tool)}
                  />
                }
              >
                <Icon icon={icon} data-icon="inline-start" />
                {label}
              </TooltipTrigger>
              <TooltipContent side="top">
                {label} <Kbd>{shortcut}</Kbd>
              </TooltipContent>
            </Tooltip>
          ))}

      {between("shapes")}
      {/* Opened by ⇧A too: by «⋯» while the button is in its menu. Not
          inside a diagram. */}
      {!diagram && (
        <div
          data-toolbar-slot={shown("library") ? "library" : undefined}
          className="flex empty:hidden"
        >
          <ShapeLibraryButton
            open={libraryOpen}
            onOpenChange={onLibraryOpenChange}
            active={state.tool === "shape"}
            disabled={locked}
            anchor={shown("library") ? undefined : more}
            onPick={(id) =>
              id === "rect" || id === "ellipse" || id === "triangle"
                ? editor()?.setTool(id)
                : editor()?.setTool("shape", id)
            }
          />
        </div>
      )}
      {!diagram && shown("last") && (
        <div data-toolbar-slot="last" className="flex">
          <LastShapeButton
            kind={state.shapeKind}
            active={state.tool === "shape"}
            disabled={locked}
            onClick={() => editor()?.setTool("shape", state.shapeKind)}
          />
        </div>
      )}

      {shown("undo") && (
        <>
          {between("history")}
          {iconButton(
            "undo",
            "Отменить",
            IconArrowBackUp,
            () => editor()?.undo(),
            <>
              Отменить <Kbd>⌘Z</Kbd>
            </>,
            locked || !state.canUndo,
          )}
          {iconButton(
            "redo",
            "Повторить",
            IconArrowForwardUp,
            () => editor()?.redo(),
            <>
              Повторить <Kbd>⇧⌘Z</Kbd>
            </>,
            locked || !state.canRedo,
          )}
        </>
      )}

      {shown("zoom") && (
        <>
          {between("zoom")}
          {iconButton(
            "zoom-out",
            "Отдалить",
            IconZoomOut,
            () => editor()?.zoomBy(1 / ZOOM_STEP),
            <>
              Отдалить <Kbd>⌘ + колесо</Kbd>
            </>,
          )}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  data-toolbar-slot="zoom"
                  className="min-w-12 px-1.5 font-display text-[13px] font-medium tabular-nums"
                  onClick={() => editor()?.resetZoom()}
                />
              }
            >
              {Math.round(state.zoom * 100)}%
            </TooltipTrigger>
            <TooltipContent side="top">Сбросить до 100%</TooltipContent>
          </Tooltip>
          {iconButton(
            "zoom-in",
            "Приблизить",
            IconZoomIn,
            () => editor()?.zoomBy(ZOOM_STEP),
            <>
              Приблизить <Kbd>⌘ + колесо</Kbd>
            </>,
          )}
        </>
      )}

      {shown("png") && between("export")}
      {/* By «⋯» while the button is in its menu. */}
      <Popover open={exportOpen} onOpenChange={setExportOpen}>
        {shown("png") && (
          <Tooltip>
            <TooltipTrigger
              render={
                <PopoverTrigger
                  render={
                    <Button
                      variant="ghost"
                      aria-label="Сохранить в PNG"
                      data-toolbar-slot="png"
                      className="pr-2.5 pl-2 text-[13px] font-normal aria-expanded:bg-muted"
                      disabled={!canExport}
                    />
                  }
                />
              }
            >
              <Icon icon={IconPhotoDown} data-icon="inline-start" />
              PNG
            </TooltipTrigger>
            <TooltipContent side="top">
              {state.selection ? "Сохранить выделенное в PNG" : "Сохранить страницу в PNG"}{" "}
              <Kbd>⇧⌘E</Kbd>
            </TooltipContent>
          </Tooltip>
        )}
        <PopoverContent
          anchor={shown("png") ? undefined : more}
          side="top"
          align="end"
          sideOffset={10}
          className="w-66 p-3"
        >
          <PngExportForm
            what={exportWhat}
            measure={measureExport}
            scale={scale}
            onScale={setScale}
            onSave={() => {
              setExportOpen(false);
              onSavePng();
            }}
          />
        </PopoverContent>
      </Popover>

      {(menu || hidden.size > 0) && (
        <>
          {groups.length > 0 && separator}
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger
                render={
                  <DropdownMenuTrigger
                    render={
                      <Button variant="ghost" size="icon" ref={more} aria-label="Ещё инструменты" />
                    }
                  />
                }
              >
                <Icon icon={IconDots} />
              </TooltipTrigger>
              <TooltipContent side="top">Ещё инструменты</TooltipContent>
            </Tooltip>
            <DropdownMenuContent side="top" align="end" sideOffset={10} className="min-w-56">
              {inserts.length > 0 && (
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Вставить</DropdownMenuLabel>
                  {inserts.map((item) => (
                    <DropdownMenuItem key={item.id} disabled={locked} onClick={run(item.run)}>
                      <Icon icon={item.icon} />
                      {item.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              )}
              {menuGroups.map((group, index) => (
                <Fragment key={group[0]?.group}>
                  {(index > 0 || inserts.length > 0) && <DropdownMenuSeparator />}
                  <DropdownMenuGroup>{group.map((slot) => menuItem(slot.id))}</DropdownMenuGroup>
                </Fragment>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
    </div>
  );
}

// Slots split into runs of one group, in order.
function groupsOf(slots: readonly ToolbarSlot[]): ToolbarSlot[][] {
  const runs: ToolbarSlot[][] = [];
  for (const slot of slots) {
    const last = runs.at(-1);
    if (last && last[0]?.group === slot.group) last.push(slot);
    else runs.push([slot]);
  }
  return runs;
}
