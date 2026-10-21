import {
  IconDots,
  IconFileZip,
  IconPhoto,
  IconZoomReset,
  type TablerIcon,
} from "@tabler/icons-react";
import { cn } from "cn";
import {
  type ComponentProps,
  Fragment,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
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
import { InsertPalette, type InsertPaletteProps } from "./InsertPalette";
import { MIND_LAYOUT_INFO, MIND_LAYOUTS } from "./mindmap";
import { PngExportForm } from "./PngExport";
import type { PaletteTab } from "./palette";
import {
  fitToolbar,
  guessWidth,
  reachesCorner,
  TOOLBAR_GUTTER,
  TOOLBAR_METRICS,
  type ToolbarSlot,
  toolbarWidth,
} from "./toolbar-fit";
import {
  ToolbarBranchLayout,
  ToolbarColumnLink,
  ToolbarEllipse,
  ToolbarExport,
  ToolbarFragment,
  ToolbarFrame,
  ToolbarInsert,
  ToolbarLine,
  ToolbarMessage,
  ToolbarMindNode,
  ToolbarNote,
  ToolbarParticipant,
  ToolbarPointer,
  ToolbarRect,
  ToolbarRedo,
  ToolbarSticker,
  ToolbarTable,
  ToolbarTriangle,
  ToolbarUndo,
  ToolbarZoomIn,
  ToolbarZoomOut,
} from "./toolbar-icons";

interface ToolInfo {
  tool: Tool;
  label: string;
  shortcut: string;
  icon: TablerIcon;
  // The lower, the sooner it goes to «⋯» on a narrow canvas.
  priority: number;
}

const NEVER = Number.POSITIVE_INFINITY;

const TOOLS: ToolInfo[] = [
  { tool: "select", label: "Выделение", shortcut: "V", icon: ToolbarPointer, priority: NEVER },
  { tool: "frame", label: "Фрейм", shortcut: "F", icon: ToolbarFrame, priority: 63 },
  { tool: "rect", label: "Прямоугольник", shortcut: "R", icon: ToolbarRect, priority: 66 },
  { tool: "ellipse", label: "Эллипс", shortcut: "O", icon: ToolbarEllipse, priority: 62 },
  { tool: "triangle", label: "Треугольник", shortcut: "T", icon: ToolbarTriangle, priority: 61 },
  { tool: "line", label: "Линия", shortcut: "L", icon: ToolbarLine, priority: 65 },
  { tool: "sticker", label: "Стикер", shortcut: "S", icon: ToolbarSticker, priority: 60 },
];

// Inside a diagram (its edit mode) its own tools, with their words, instead
// of the shapes: they act on the diagram being edited.
interface DiagramAction {
  id: string;
  label: string;
  shortcut?: string;
  icon: TablerIcon;
  priority: number;
  run(editor: CanvasEditor): void;
  // Whether it has something to act on (else it is disabled, its tooltip
  // saying why: `reason`).
  ready?(state: EditorState): boolean;
  reason?: string;
  // Whether it is armed (drawn pressed).
  pressed?(state: EditorState): boolean;
}

const DIAGRAM_ACTIONS: Record<DiagramKind, DiagramAction[]> = {
  datamodel: [
    {
      id: "er:table",
      label: "Таблица",
      shortcut: "T",
      icon: ToolbarTable,
      priority: 66,
      run: (e) => e.addErTable(),
    },
    {
      id: "er:link",
      label: "Связь колонок",
      icon: ToolbarColumnLink,
      priority: 64,
      run: (e) => e.linkErColumn(),
      // From the picked column to the one clicked next in another table.
      ready: (state) =>
        !!state.selection?.er?.picked?.column && !state.selection.er.picked.relation,
      reason: "Сначала выберите колонку",
      pressed: (state) => !!state.selection?.er?.link,
    },
    {
      id: "er:note",
      label: "Заметка",
      icon: ToolbarNote,
      priority: 61,
      run: (e) => e.addErNote(),
    },
  ],
  sequence: [
    {
      id: "seq:participant",
      label: "Участник",
      shortcut: "P",
      icon: ToolbarParticipant,
      priority: 66,
      run: (e) => e.addParticipant(),
    },
    {
      id: "seq:message",
      label: "Сообщение",
      shortcut: "M",
      icon: ToolbarMessage,
      priority: 66,
      run: (e) => e.addSeqMessage(),
    },
    {
      id: "seq:fragment",
      label: "Фрагмент",
      shortcut: "G",
      icon: ToolbarFragment,
      priority: 62,
      run: (e) => e.wrapSeq("alt"),
    },
    {
      id: "seq:note",
      label: "Заметка",
      shortcut: "N",
      icon: ToolbarNote,
      priority: 61,
      run: (e) => e.addSeqNote(),
    },
  ],
  mindmap: [
    {
      id: "mind:node",
      label: "Узел",
      shortcut: "Tab",
      icon: ToolbarMindNode,
      priority: 66,
      run: (e) => e.addMindChild(),
    },
  ],
};

// Inside a diagram: the pointer and «Фрейм» (which leaves the diagram and
// arms the frame tool on the page — `CanvasEditor.setTool`), its own tools,
// then the sticker with its word.
const DIAGRAM_TOOLS: ToolInfo[] = TOOLS.filter(
  (tool) => tool.tool === "select" || tool.tool === "frame" || tool.tool === "sticker",
);
// The tools drawn as icons in the toggle group inside a diagram.
const DIAGRAM_ICON_TOOLS = new Set<Tool>(["select", "frame"]);

const ZOOM_STEP = 1.25;

// Words of the controls drawn with them (a diagram's tools), for the width
// guessed before they were on screen (toolbar-fit.ts `guessWidth`).
const LABELS: Record<string, string> = {
  "mind:layout": "Структура ветки",
  "tool:sticker": "Стикер",
  ...Object.fromEntries(
    Object.values(DIAGRAM_ACTIONS)
      .flat()
      .map((action) => [action.id, action.label]),
  ),
};

// The agent's bubble in the canvas' bottom-right corner (right-4, 42 px) and
// some air.
const BUBBLE_CORNER = 16 + 42 + 8;

// Every control is 32 px square (the design's «Панель холста»); a diagram's
// tools carry their words at 12.5 px, 7 px before the icon and 9 after.
const ICON_CONTROL = "size-8 min-w-8 px-0";
const WORDED = "h-8 gap-1.5 pr-[9px] pl-[7px] font-normal text-[12.5px]";
// The design's icons: 16 px, stroked 1.75.
const STROKE = 1.75;

const PRESSED =
  "aria-pressed:bg-primary/13 aria-pressed:text-primary hover:aria-pressed:bg-primary/13 hover:aria-pressed:text-primary";
const OPEN =
  "aria-expanded:bg-primary/13 aria-expanded:text-primary hover:aria-expanded:bg-primary/13 hover:aria-expanded:text-primary data-active:bg-primary/13 data-active:text-primary hover:data-active:bg-primary/13 hover:data-active:text-primary";

// A toolbar button that opens a menu or a popover: its icon with a small
// triangle in the bottom-right corner; pressed (the active tool's look)
// while what it opens is open (`aria-expanded`), or `active` (something it
// opened by way of its menu is).
// `iconClassName` sizes the icon (default 16 px); the marker is 7 px (its
// own size: buttons make an svg without one 16 px).
export function MenuButton({
  icon,
  active = false,
  className,
  iconClassName,
  ...props
}: ComponentProps<typeof Button> & {
  icon: TablerIcon;
  active?: boolean;
  iconClassName?: string;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      data-active={active || undefined}
      className={cn("relative", OPEN, className)}
      {...props}
    >
      <Icon icon={icon} stroke={STROKE} className={iconClassName} />
      <svg
        width="7"
        height="7"
        viewBox="0 0 8 8"
        className="absolute right-0.75 bottom-0.75 size-1.75"
        data-menu-marker=""
        aria-hidden
      >
        <path d="M7 1v6H1z" fill="currentColor" opacity=".7" />
      </svg>
    </Button>
  );
}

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
  insert,
  onSavePng,
  onExportProject,
  onCorner,
}: {
  editor(): CanvasEditor | null;
  state: EditorState;
  locked: boolean;
  // A viewer's page: the editing controls (disabled) go to «⋯» first, so
  // zoom and «Экспорт» stay.
  viewOnly?: boolean;
  // «Экспорт» works once the page is synced (viewers too).
  canExport: boolean;
  // What «Картинка PNG…» saves («Вся страница», «Фрейм «PROD»»…) and how big
  // it is drawn (world px; null: nothing).
  exportWhat: string;
  measureExport(): Promise<Box | null>;
  // «+ Вставить»: the section its palette is open on (null: closed); what
  // is chosen in it the page puts in.
  insert: Omit<InsertPaletteProps, "tab"> & {
    open: PaletteTab | null;
    onOpenChange(tab: PaletteTab | null): void;
  };
  // Saves at the remembered scale (export-prefs.ts).
  onSavePng(): void;
  // «Экспорт» → «Проект целиком…»: the project's export dialog.
  onExportProject?(): void;
  onCorner?(taken: boolean): void;
}) {
  // «Экспорт» → «Картинка PNG…»: its scale and size, then «Сохранить».
  const [exportOpen, setExportOpen] = useState(false);
  const [structureMenu, setStructureMenu] = useState(false);
  const scale = useExportPrefs((prefs) => prefs.scale);
  const setScale = useExportPrefs((prefs) => prefs.setScale);
  const bar = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const exportButton = useRef<HTMLButtonElement>(null);
  const paletteSearch = useRef<HTMLInputElement>(null);
  // The palette's section, kept while it closes.
  const paletteTab = useRef<PaletteTab>("all");
  if (insert.open) paletteTab.current = insert.open;

  // Inside a diagram: its own tools (with their words), the pointer and the
  // sticker; else the tools and «+ Вставить» (not inside a diagram).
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
        ...tools.filter((t) => DIAGRAM_ICON_TOOLS.has(t.tool)).map(toolSlot),
        ...actions.map((action) => ({
          id: action.id,
          group: "tools",
          priority: editing(action.priority),
        })),
        ...(diagram === "mindmap"
          ? [{ id: "mind:layout", group: "tools", priority: editing(61) }]
          : []),
        ...tools.filter((t) => !DIAGRAM_ICON_TOOLS.has(t.tool)).map(toolSlot),
      ]
    : // «+ Вставить» right after the tools, no separator between (the design).
      [...tools.map(toolSlot), { id: "insert", group: "tools", priority: editing(64) }];
  slots.push(
    { id: "undo", group: "history", unit: "history", priority: editing(20) },
    { id: "redo", group: "history", unit: "history", priority: editing(20) },
    { id: "zoom-out", group: "zoom", unit: "zoom", priority: 10 },
    { id: "zoom", group: "zoom", unit: "zoom", priority: 10 },
    { id: "zoom-in", group: "zoom", unit: "zoom", priority: 10 },
    { id: "export", group: "export", priority: 30 },
  );

  // Measured widths of the controls (by slot), and the room (the canvas').
  const widths = useRef(new Map<string, number>());
  const [, setMeasured] = useState(0);
  const [room, setRoom] = useState<number | null>(null);
  const widthOf = (id: string) =>
    widths.current.get(id) ?? guessWidth(id, diagram ? LABELS[id] : undefined);
  const available = room === null ? Number.POSITIVE_INFINITY : room - 2 * TOOLBAR_GUTTER;
  const hidden = fitToolbar(slots, widthOf, available, TOOLBAR_METRICS);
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
    reachesCorner(room, toolbarWidth(slots, widthOf, hidden, TOOLBAR_METRICS), BUBBLE_CORNER);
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
  const groups = ["tools", "history", "zoom", "export"].filter((group) =>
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
            className={cn(ICON_CONTROL, PRESSED)}
            disabled={locked && tool !== "select"}
          />
        }
      >
        <Icon icon={icon} stroke={STROKE} />
      </TooltipTrigger>
      <TooltipContent side="top">
        {label} <Kbd>{shortcut}</Kbd>
      </TooltipContent>
    </Tooltip>
  );

  const iconButton = (
    id: string,
    label: string,
    icon: TablerIcon,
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
        <Icon icon={icon} stroke={STROKE} />
      </TooltipTrigger>
      <TooltipContent side="top">{tip}</TooltipContent>
    </Tooltip>
  );

  // «Экспорт»: a picture of the page (or the selection) or the whole project.
  const exportItems = (
    <DropdownMenuGroup>
      <DropdownMenuItem disabled={!canExport} onClick={() => setExportOpen(true)}>
        <Icon icon={IconPhoto} />
        Картинка PNG…
        <DropdownMenuShortcut>⇧⌘E</DropdownMenuShortcut>
      </DropdownMenuItem>
      <DropdownMenuItem disabled={!canExport || !onExportProject} onClick={onExportProject}>
        <Icon icon={IconFileZip} />
        Проект целиком…
      </DropdownMenuItem>
    </DropdownMenuGroup>
  );

  // «⋯»: what did not fit, in the bar's order and groups.
  const menuGroups = groupsOf(slots.filter((slot) => hidden.has(slot.id)));
  const menuItem = (id: string): ReactNode => {
    const action = actions.find((a) => a.id === id);
    if (action) {
      return (
        <DropdownMenuItem
          key={id}
          disabled={locked || action.ready?.(state) === false}
          onClick={run(action.run)}
        >
          <Icon icon={action.icon} stroke={STROKE} />
          {action.label}
          {action.shortcut && <DropdownMenuShortcut>{action.shortcut}</DropdownMenuShortcut>}
        </DropdownMenuItem>
      );
    }
    if (id === "mind:layout") {
      return (
        <DropdownMenuSub key={id}>
          <DropdownMenuSubTrigger disabled={locked}>
            <Icon icon={ToolbarBranchLayout} stroke={STROKE} />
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
          <Icon icon={tool.icon} stroke={STROKE} />
          {tool.label}
          <DropdownMenuShortcut>{tool.shortcut}</DropdownMenuShortcut>
        </DropdownMenuItem>
      );
    }
    switch (id) {
      case "insert":
        return (
          <DropdownMenuItem key={id} disabled={locked} onClick={() => insert.onOpenChange("all")}>
            <Icon icon={ToolbarInsert} stroke={STROKE} />
            Вставить…
            <DropdownMenuShortcut>/</DropdownMenuShortcut>
          </DropdownMenuItem>
        );
      case "undo":
        return (
          <DropdownMenuItem
            key={id}
            disabled={locked || !state.canUndo}
            onClick={() => editor()?.undo()}
          >
            <Icon icon={ToolbarUndo} stroke={STROKE} />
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
            <Icon icon={ToolbarRedo} stroke={STROKE} />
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
            <Icon icon={ToolbarZoomOut} stroke={STROKE} />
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
            <Icon icon={ToolbarZoomIn} stroke={STROKE} />
            Приблизить
          </DropdownMenuItem>
        );
      case "export":
        return (
          <DropdownMenuSub key={id}>
            <DropdownMenuSubTrigger disabled={!canExport}>
              <Icon icon={ToolbarExport} stroke={STROKE} />
              Экспорт
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>{exportItems}</DropdownMenuSubContent>
          </DropdownMenuSub>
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
      className="absolute bottom-4 left-1/2 flex w-max -translate-x-1/2 items-center gap-0.5 rounded-[12px] border bg-card p-1 text-secondary-foreground shadow-toolbar [&_button]:rounded-lg [&_button:disabled]:text-input [&_button:disabled]:opacity-100 [&_button[data-disabled]]:text-input [&_button[data-disabled]]:opacity-100"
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
          .filter((t) => (!diagram || DIAGRAM_ICON_TOOLS.has(t.tool)) && shown(`tool:${t.tool}`))
          .map(toolItem)}
      </ToggleGroup>
      {actions
        .filter((action) => shown(action.id))
        .map((action) => {
          // Disabled for want of something to act on: still hovered and
          // focused, its tooltip saying why.
          const waiting = action.ready?.(state) === false;
          return (
            <Tooltip key={action.id}>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    data-toolbar-slot={action.id}
                    aria-pressed={action.pressed ? action.pressed(state) : undefined}
                    className={cn(WORDED, PRESSED)}
                    disabled={locked || waiting}
                    focusableWhenDisabled={!locked && waiting}
                    onClick={run(action.run)}
                  />
                }
              >
                <Icon icon={action.icon} stroke={STROKE} />
                {action.label}
              </TooltipTrigger>
              <TooltipContent side="top">
                {action.label}
                {waiting && action.reason ? ` · ${action.reason.toLowerCase()}` : null}
                {action.shortcut && (
                  <>
                    {" "}
                    <Kbd>{action.shortcut}</Kbd>
                  </>
                )}
              </TooltipContent>
            </Tooltip>
          );
        })}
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
                      className={cn(WORDED, "aria-expanded:bg-muted")}
                      disabled={locked}
                    />
                  }
                />
              }
            >
              <Icon icon={ToolbarBranchLayout} stroke={STROKE} />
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
          .filter((t) => !DIAGRAM_ICON_TOOLS.has(t.tool) && shown(`tool:${t.tool}`))
          .map(({ tool, label, shortcut, icon }) => (
            <Tooltip key={tool}>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    aria-pressed={state.tool === tool}
                    data-toolbar-slot={`tool:${tool}`}
                    className={cn(WORDED, PRESSED)}
                    disabled={locked}
                    onClick={() => editor()?.setTool(state.tool === tool ? "select" : tool)}
                  />
                }
              >
                <Icon icon={icon} stroke={STROKE} />
                {label}
              </TooltipTrigger>
              <TooltipContent side="top">
                {label} <Kbd>{shortcut}</Kbd>
              </TooltipContent>
            </Tooltip>
          ))}

      {/* Opened by «/» and ⇧A too: by «⋯» while the button is in its menu.
          Not inside a diagram. */}
      {!diagram && (
        <Popover
          open={insert.open !== null}
          onOpenChange={(open) => insert.onOpenChange(open ? "all" : null)}
        >
          {shown("insert") && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <PopoverTrigger
                    render={
                      <MenuButton
                        icon={ToolbarInsert}
                        iconClassName="size-4.5"
                        aria-label="Вставить"
                        data-toolbar-slot="insert"
                        disabled={locked}
                      />
                    }
                  />
                }
              />
              <TooltipContent side="top">
                Вставить <Kbd>/</Kbd>
              </TooltipContent>
            </Tooltip>
          )}
          <PopoverContent
            anchor={shown("insert") ? undefined : more}
            side="top"
            sideOffset={10}
            aria-label="Вставить"
            initialFocus={paletteSearch}
            // What is put in may be typed into straight away (its label):
            // the focus is not taken back to the button.
            finalFocus={false}
            className="w-150 max-w-[calc(100vw-16px)] gap-0 rounded-[14px] p-3"
          >
            {/* Mounted while the popover is (its search starts empty each
                time); the section it was on stays while it closes. */}
            <InsertPalette
              searchRef={paletteSearch}
              projectId={insert.projectId}
              tab={insert.open ?? paletteTab.current}
              agent={insert.agent}
              recent={insert.recent}
              onChoose={insert.onChoose}
            />
          </PopoverContent>
        </Popover>
      )}

      {shown("undo") && (
        <>
          {between("history")}
          {iconButton(
            "undo",
            "Отменить",
            ToolbarUndo,
            () => editor()?.undo(),
            <>
              Отменить <Kbd>⌘Z</Kbd>
            </>,
            locked || !state.canUndo,
          )}
          {iconButton(
            "redo",
            "Повторить",
            ToolbarRedo,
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
            ToolbarZoomOut,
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
                  className="min-w-15 px-1.5 font-display text-[13px] font-medium tabular-nums"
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
            ToolbarZoomIn,
            () => editor()?.zoomBy(ZOOM_STEP),
            <>
              Приблизить <Kbd>⌘ + колесо</Kbd>
            </>,
          )}
        </>
      )}

      {shown("export") && (
        <>
          {between("export")}
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger
                render={
                  <DropdownMenuTrigger
                    render={
                      <MenuButton
                        ref={exportButton}
                        icon={ToolbarExport}
                        aria-label="Экспорт"
                        active={exportOpen}
                        data-toolbar-slot="export"
                        disabled={!canExport}
                      />
                    }
                  />
                }
              />
              <TooltipContent side="top">Экспорт · PNG, файл проекта</TooltipContent>
            </Tooltip>
            {/* Its items open a popover or a dialog that takes the focus. */}
            <DropdownMenuContent
              side="top"
              align="end"
              sideOffset={10}
              finalFocus={false}
              className="min-w-52"
            >
              {exportItems}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
      {/* «Картинка PNG…»: by «Экспорт», or by «⋯» while that is in its menu. */}
      <Popover open={exportOpen} onOpenChange={setExportOpen}>
        <PopoverContent
          anchor={shown("export") ? exportButton : more}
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

      {hidden.size > 0 && (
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
                <Icon icon={IconDots} stroke={STROKE} />
              </TooltipTrigger>
              <TooltipContent side="top">Ещё инструменты</TooltipContent>
            </Tooltip>
            {/* Some items open a popover (the palette, «Картинка PNG…») that takes
                the focus; the rest leave it on the canvas. */}
            <DropdownMenuContent
              side="top"
              align="end"
              sideOffset={10}
              finalFocus={false}
              className="min-w-56"
            >
              {menuGroups.map((group, index) => (
                <Fragment key={group[0]?.group}>
                  {index > 0 && <DropdownMenuSeparator />}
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
