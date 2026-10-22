import {
  IconArrowUpRight,
  IconChevronDown,
  IconDots,
  IconLayoutAlignBottom,
  IconLayoutAlignCenter,
  IconLayoutAlignLeft,
  IconLayoutAlignMiddle,
  IconLayoutAlignRight,
  IconLayoutAlignTop,
  IconLayoutDistributeHorizontal,
  IconLayoutDistributeVertical,
  IconPhoto,
  type TablerIcon,
} from "@tabler/icons-react";
import { cn } from "cn";
import { useEffect, useRef, useState } from "react";
import {
  IconOutlineMindmap,
  IconOutlineSequence,
  IconOutlineTable,
  IconWrapContainer,
} from "@/components/custom-icons";
import { Icon } from "@/components/icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { plural } from "@/lib/plural";
import type { AlignOp } from "./align";
import { LINE_ROUTES } from "./BundlePanel";
import type { BundleMode } from "./bundle";
import { type ConvertKind, convertBlocked, isConvertBlockType, unitsLabel } from "./convert";
import type { CanvasEditor, Selection } from "./editor";
import { useExportPrefs } from "./export-prefs";
import { AssetImage, IconPicker, useUploadPicker } from "./IconLibrary";
import { barAbove, constrainOverlay } from "./overlay-placement";
import { ShapeFormField } from "./ShapeFormField";
import { matchesPreset, PresetGrid } from "./StylePanel";
import { BUILT_IN_PRESETS, type Routing, resolveColor, toCss } from "./style";

// An open menu marks its button (the spec's «активная кнопка с открытым меню»).
const button =
  "flex h-7 min-w-7 items-center justify-center gap-1.25 rounded-md px-1.75 text-[12.5px] text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 aria-expanded:bg-primary/13 aria-expanded:font-medium aria-expanded:text-primary";

const Chevron = () => (
  <Icon icon={IconChevronDown} className="size-2.5 flex-none text-muted-foreground" />
);
const Divider = () => <span aria-hidden className="mx-0.5 h-4.5 w-px flex-none bg-border" />;

// Keeps a bar over the selection's top-left, placed again whenever the
// canvas is drawn (pan, zoom, the selection moved), hidden while something
// is dragged.
// `wrap`: over the container «В контейнер» would make, when there is one
// (the selection's bar, the design's 1.6 and 4.2), so its preview is clear.
// `frame`: a frame's bar, over its name (and the sheet caption on its line).
function useOverSelection(editor: CanvasEditor, wrap = false, frame?: string) {
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const place = () => {
      const box = (wrap && editor.wrapScreenBox()) || editor.selectionScreenBox();
      const bar = barRef.current;
      const host = bar?.offsetParent;
      if (box && bar && host instanceof HTMLElement) {
        const labelTop = frame ? editor.frameLabelTop(frame) : null;
        const { x, y } = constrainOverlay(
          barAbove(box, bar.offsetHeight, labelTop),
          { width: bar.offsetWidth, height: bar.offsetHeight },
          { width: host.clientWidth, height: host.clientHeight },
        );
        bar.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        bar.style.visibility = editor.busy ? "hidden" : "visible";
      }
    };
    place();
    return editor.onFrame(place);
  }, [editor, wrap, frame]);
  return barRef;
}

const barClass =
  "absolute top-0 left-0 z-10 flex items-center gap-0.5 rounded-[10px] border bg-card p-0.75 shadow-toolbar";

// The mini bar over a selected block (the design's 17.6): its form, colour
// (the style presets), icon, «Связь» (a line from it to the next block
// clicked) and «⋯» for the rest. It follows the block and keeps out of the
// way while something is dragged.
export function BlockMiniBar({
  editor,
  projectId,
  selection,
  onSaveComponent,
}: {
  editor: CanvasEditor;
  projectId: string;
  selection: Selection;
  // «Сохранить как компонент» (components.ts); absent: not offered.
  onSaveComponent?(): void;
}) {
  const barRef = useOverSelection(editor);
  const [iconsOpen, setIconsOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const picker = useUploadPicker(projectId, (records) =>
    editor.setIcons([...selection.icons, ...records.map((record) => record.id)]),
  );
  const id = selection.ids[0] as string;

  const { style } = selection;
  const current = BUILT_IN_PRESETS.find((preset) => matchesPreset(style, preset));
  const firstIcon = selection.icons[0];
  return (
    <div ref={barRef} role="toolbar" aria-label="Действия с блоком" className={barClass}>
      {selection.form && (
        <ShapeFormField
          bar
          value={selection.form}
          disabled={false}
          onChange={(form) => editor.setShape(form)}
        />
      )}
      <Popover open={colorOpen} onOpenChange={setColorOpen}>
        <Tooltip>
          <TooltipTrigger
            render={
              <PopoverTrigger
                render={<button type="button" aria-label="Цвет блока" className={button} />}
              />
            }
          >
            <span
              className="size-4 rounded-[4px] border-[1.5px]"
              style={{
                background:
                  style.fillStyle === "none"
                    ? "transparent"
                    : toCss(resolveColor(style.fillColor, false)),
                borderColor: toCss(resolveColor(style.strokeColor, false)),
              }}
            />
            <Chevron />
          </TooltipTrigger>
          <TooltipContent>Цвет блока</TooltipContent>
        </Tooltip>
        <PopoverContent side="bottom" align="start" sideOffset={8} className="w-62 gap-1.5 p-3">
          <span className="font-semibold text-xs">Стиль</span>
          <PresetGrid
            label="Встроенные стили"
            presets={BUILT_IN_PRESETS}
            current={current}
            dark={false}
            disabled={false}
            onApply={(preset) => editor.applyStyle(preset.style)}
          />
        </PopoverContent>
      </Popover>
      <Popover open={iconsOpen} onOpenChange={setIconsOpen}>
        <Tooltip>
          <TooltipTrigger
            render={
              <PopoverTrigger
                render={<button type="button" aria-label="Иконка блока" className={button} />}
              />
            }
          >
            {firstIcon ? (
              <AssetImage projectId={projectId} assetId={firstIcon} className="size-4" />
            ) : (
              <Icon icon={IconPhoto} className="size-3.75 text-muted-foreground" />
            )}
            <Chevron />
          </TooltipTrigger>
          <TooltipContent>Иконка блока</TooltipContent>
        </Tooltip>
        <PopoverContent
          side="bottom"
          align="start"
          sideOffset={8}
          className="w-auto gap-0 overflow-hidden p-0 pt-3"
        >
          <IconPicker
            projectId={projectId}
            picked={selection.icons}
            onToggle={(asset) =>
              editor.setIcons(
                selection.icons.includes(asset.id)
                  ? selection.icons.filter((other) => other !== asset.id)
                  : [...selection.icons, asset.id],
              )
            }
            picker={picker}
          />
        </PopoverContent>
      </Popover>
      <Divider />
      <Tooltip>
        <TooltipTrigger
          render={
            <button type="button" className={button} onClick={() => editor.connectFrom(id)} />
          }
        >
          <Icon icon={IconArrowUpRight} className="size-3.75" />
          Связь
        </TooltipTrigger>
        <TooltipContent>Провести связь к другому блоку — щёлкните по нему</TooltipContent>
      </Tooltip>
      <Divider />
      <MoreMenu
        editor={editor}
        onSaveComponent={selection.canSaveComponent ? onSaveComponent : undefined}
      />
    </div>
  );
}

// The mini bar over a single selected frame: «PNG» saves its content as
// ⇧⌘E does (`<frame name>.png`, at the scale remembered for pictures).
// Nothing that edits, so viewers get it too. Over the frame's name, placed
// and hidden as the block's bar.
export function FrameMiniBar({
  editor,
  frame,
  onSavePng,
}: {
  editor: CanvasEditor;
  frame: string;
  onSavePng(): void;
}) {
  const barRef = useOverSelection(editor, false, frame);
  const scale = useExportPrefs((prefs) => prefs.scale);
  return (
    <div ref={barRef} role="toolbar" aria-label="Действия с фреймом" className={barClass}>
      <Tooltip>
        <TooltipTrigger render={<button type="button" className={button} onClick={onSavePng} />}>
          <Glyph d={DOWNLOAD_GLYPH} className="size-3.5" />
          PNG
        </TooltipTrigger>
        <TooltipContent>Сохранить фрейм в PNG · ⇧⌘E · {scale}×</TooltipContent>
      </Tooltip>
    </div>
  );
}

// «⋯»: the rest of what the selection can do (several units: grouping too;
// a single block: saving it as a component).
function MoreMenu({
  editor,
  group = false,
  onSaveComponent,
}: {
  editor: CanvasEditor;
  group?: boolean;
  onSaveComponent?(): void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<button type="button" aria-label="Ещё" className={cn(button, "px-1")} />}
      >
        <Icon icon={IconDots} className="size-3.75 flex-none" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={8} className="min-w-52">
        {group && (
          <DropdownMenuItem onClick={() => editor.groupSelection()}>
            Сгруппировать <DropdownMenuShortcut>⌘G</DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        {onSaveComponent && (
          <DropdownMenuItem onClick={onSaveComponent}>Сохранить как компонент</DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => editor.duplicateSelection()}>
          Дублировать <DropdownMenuShortcut>⌘D</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => editor.arrangeSelection("front")}>
          На передний план <DropdownMenuShortcut>⌥⌘]</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => editor.arrangeSelection("back")}>
          На задний план <DropdownMenuShortcut>⌥⌘[</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => editor.deleteSelection()}>
          Удалить <DropdownMenuShortcut>⌫</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// «Превратить»: the diagrams the blocks can become (convert.ts), each with
// what it makes of them — or, when it can't, why.
// Each on its own tinted tile, as the design's 1.6 draws them.
const CONVERSIONS: {
  kind: ConvertKind;
  name: string;
  hint: string;
  icon: TablerIcon;
  tint: string;
}[] = [
  {
    kind: "sequence",
    name: "Последовательность",
    hint: "блоки → участники, связи → сообщения",
    icon: IconOutlineSequence,
    tint: "bg-primary-soft text-primary-soft-foreground",
  },
  {
    kind: "mindmap",
    name: "Карта мыслей",
    hint: "верхний блок — корень, связи — ветки",
    icon: IconOutlineMindmap,
    tint: "bg-success/12 text-success",
  },
  {
    kind: "datamodel",
    name: "Модель данных",
    hint: "таблицы → модель данных",
    icon: IconOutlineTable,
    tint: "bg-warning/14 text-warning",
  },
];

const ALIGN_ITEMS: { op: AlignOp; label: string; icon: TablerIcon }[] = [
  { op: "left", label: "По левому краю", icon: IconLayoutAlignLeft },
  { op: "hcenter", label: "По центру", icon: IconLayoutAlignCenter },
  { op: "right", label: "По правому краю", icon: IconLayoutAlignRight },
  { op: "top", label: "По верхнему краю", icon: IconLayoutAlignTop },
  { op: "vcenter", label: "По середине", icon: IconLayoutAlignMiddle },
  { op: "bottom", label: "По нижнему краю", icon: IconLayoutAlignBottom },
];

const DISTRIBUTE_ITEMS: { axis: "x" | "y"; label: string; icon: TablerIcon }[] = [
  { axis: "x", label: "Равные промежутки по горизонтали", icon: IconLayoutDistributeVertical },
  { axis: "y", label: "Равные промежутки по вертикали", icon: IconLayoutDistributeHorizontal },
];

// The mini bar over several selected units — blocks, groups, frames — (the
// design's 1.6 and 4.2): how many, «Превратить ▾» (a sequence or a mind map
// of the blocks, put beside them), «Выровнять ▾» (align and distribute, as
// the panel does) and «⋯». Placed and hidden as the block's bar.
export function SelectionMiniBar({
  editor,
  selection,
}: {
  editor: CanvasEditor;
  selection: Selection;
}) {
  const barRef = useOverSelection(editor, true);
  const blocks = selection.kinds.filter(isConvertBlockType).length;
  return (
    <div ref={barRef} role="toolbar" aria-label="Действия с выделением" className={barClass}>
      <span className="flex-none px-1.75 text-[12.5px] text-muted-foreground tabular-nums">
        {unitsLabel(selection.shapes, selection.kinds)}
      </span>
      <Divider />
      {/* Hovered or focused, the canvas previews the container (4.2) and
          the button is tinted as the design draws it then. */}
      <button
        type="button"
        className={cn(
          button,
          "hover:bg-primary/13 hover:text-primary focus-visible:bg-primary/13 focus-visible:text-primary",
        )}
        onClick={() => editor.wrapInContainer()}
        onPointerEnter={() => editor.previewWrap(true)}
        onPointerLeave={() => editor.previewWrap(false)}
        onFocus={() => editor.previewWrap(true)}
        onBlur={() => editor.previewWrap(false)}
      >
        <Icon icon={IconWrapContainer} className="size-3.5 flex-none" />В контейнер
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<button type="button" className={button} />}>
          <Glyph d={CONVERT_GLYPH} className="size-3.5" />
          Превратить
          <Chevron />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={8} className="w-80">
          {CONVERSIONS.map(({ kind, name, hint, icon, tint }) => {
            const reason = convertBlocked(kind, blocks);
            return (
              <DropdownMenuItem
                key={kind}
                disabled={reason !== null}
                className="min-h-12 items-center gap-2.5 py-1 data-disabled:opacity-45"
                onClick={() => editor.convertSelection(kind)}
              >
                <span
                  className={cn(
                    "flex size-7 flex-none items-center justify-center rounded-[7px]",
                    tint,
                  )}
                >
                  <Icon icon={icon} className="size-3.75" />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium text-[13px]">{name}</span>
                  <span className="truncate text-[11.5px] text-muted-foreground leading-[1.35]">
                    {reason ?? hint}
                  </span>
                </span>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger render={<button type="button" className={button} />}>
          <Glyph d={ALIGN_GLYPH} className="size-3.5" />
          Выровнять
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={8} className="min-w-64">
          {ALIGN_ITEMS.map(({ op, label, icon }) => (
            <DropdownMenuItem key={op} onClick={() => editor.alignSelection(op)}>
              <Icon icon={icon} className="flex-none" />
              {label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          {DISTRIBUTE_ITEMS.map(({ axis, label, icon }) => (
            <DropdownMenuItem
              key={axis}
              disabled={selection.shapes < 3}
              className="items-start data-disabled:opacity-45"
              onClick={() => editor.distributeSelection(axis)}
            >
              <Icon icon={icon} className="mt-0.5 flex-none" />
              <span className="flex flex-col">
                {label}
                {selection.shapes < 3 && (
                  <span className="text-muted-foreground text-xs">
                    нужны три элемента или больше
                  </span>
                )}
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <MoreMenu editor={editor} group />
    </div>
  );
}

// A small stroked glyph from the design's own paths (24 × 24).
function Glyph({ d, className }: { d: string; className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-3.75 flex-none", className)}
    >
      <path d={d} />
    </svg>
  );
}

// The design's 1.6 bar: «Превратить» (two opposed arrows), «Выровнять»
// (an edge with two bars against it).
const CONVERT_GLYPH = "M4 7h11l-3-3M20 17H9l3 3";
const ALIGN_GLYPH = "M3 3v18M7 7h10v4H7zM7 14h6v4H7z";
const GATHER_GLYPH = "M3 12h8M11 12c4 0 5-6 10-6M11 12h10M11 12c4 0 5 6 10 6";
const LINE_GLYPH = "M4 18 L10 8 L14 14 L20 5";
// The design's export glyph (the page panel's «PNG или файл проекта»).
const DOWNLOAD_GLYPH = "M12 15V3M7 10l5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4";
const TAKE_OUT_GLYPH = "M3 12h9M12 12l6-6M15 6h3v3";

// «Собрать в пучок ▾»'s choices (the design's 6.2).
const BUNDLE_VIEWS: { mode: BundleMode; name: string; hint: string; glyph: string }[] = [
  {
    mode: "bus",
    name: "Шина",
    hint: "одна линия, от неё отводы под прямым углом к каждой цели",
    glyph: "M3 12h18M8 12v6M14 12v6M19 12V5",
  },
  {
    mode: "metro",
    name: "Метро",
    hint: "все связи идут параллельно, ответвления у контейнеров",
    glyph: "M3 12h10M13 12V6h8M13 12h8M13 12v6h8",
  },
];

// The mini bar over several selected lines (the design's 5.9, 6.2): how
// many, «Собрать в пучок ▾» — Шина or Метро — (or why not, when they share
// no block), «Линия ▾» — how they run — and «⋯».
// Placed and hidden as the block's bar.
export function LinesMiniBar({
  editor,
  bundle,
  routing,
  onRouting,
}: {
  editor: CanvasEditor;
  bundle: Extract<NonNullable<Selection["bundle"]>, { kind: "lines" }>;
  routing: Routing;
  onRouting(routing: Routing): void;
}) {
  const barRef = useOverSelection(editor);
  const [open, setOpen] = useState(false);
  const gather = (mode: BundleMode) => {
    setOpen(false);
    editor.gatherSelection({ mode });
  };
  return (
    <div ref={barRef} role="toolbar" aria-label="Действия со связями" className={barClass}>
      <span className="flex-none px-1.75 text-[12.5px] text-muted-foreground tabular-nums">
        {bundle.lines} {plural(bundle.lines, ["связь", "связи", "связей"])}
      </span>
      <Divider />
      <Popover open={open} onOpenChange={setOpen}>
        <Tooltip>
          <TooltipTrigger
            render={
              <PopoverTrigger
                disabled={!!bundle.reason}
                render={<button type="button" className={cn(button, "disabled:opacity-45")} />}
              />
            }
          >
            <Glyph d={GATHER_GLYPH} />
            Собрать в пучок
            <Chevron />
          </TooltipTrigger>
          <TooltipContent>
            {bundle.reason ? `Нельзя: ${bundle.reason}` : "Собрать в пучок · B"}
          </TooltipContent>
        </Tooltip>
        <PopoverContent side="bottom" align="start" sideOffset={8} className="w-80 gap-0 p-1.5">
          {BUNDLE_VIEWS.map(({ mode, name, hint, glyph }) => (
            <button
              key={mode}
              type="button"
              className="flex min-h-12 items-center gap-2.5 rounded-lg px-2 py-1 text-left outline-none hover:bg-accent focus-visible:bg-accent aria-pressed:bg-accent"
              aria-pressed={bundle.mode === mode}
              onClick={() => gather(mode)}
            >
              <span className="flex size-7 flex-none items-center justify-center rounded-[7px] bg-primary-soft text-primary-soft-foreground">
                <Glyph d={glyph} />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="font-medium text-[13px]">{name}</span>
                <span className="text-[11.5px] text-muted-foreground leading-snug">{hint}</span>
              </span>
            </button>
          ))}
        </PopoverContent>
      </Popover>
      <DropdownMenu>
        <DropdownMenuTrigger render={<button type="button" className={button} />}>
          <Glyph d={LINE_GLYPH} />
          Линия
          <Chevron />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={8} className="min-w-40">
          <DropdownMenuRadioGroup
            value={routing}
            onValueChange={(value) => onRouting(value as Routing)}
          >
            {LINE_ROUTES.map((item) => (
              <DropdownMenuRadioItem key={item.value} value={item.value} closeOnClick>
                {item.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <MoreMenu editor={editor} />
    </div>
  );
}

// The mini bar over a link picked in its bundle (the design's 6.5): «A → B»,
// «Вынуть из пучка» and «⋯».
export function BundleLinkMiniBar({ editor, route }: { editor: CanvasEditor; route: string }) {
  const barRef = useOverSelection(editor);
  return (
    <div ref={barRef} role="toolbar" aria-label="Действия со связью в пучке" className={barClass}>
      <span className="max-w-56 flex-none truncate px-1.75 text-[12.5px] text-muted-foreground">
        {route}
      </span>
      <Divider />
      <button
        type="button"
        className={cn(button, "bg-primary/13 font-medium text-primary hover:bg-primary/18")}
        onClick={() => editor.takeOutOfBundle()}
      >
        <Glyph d={TAKE_OUT_GLYPH} />
        Вынуть из пучка
      </button>
      <MoreMenu editor={editor} />
    </div>
  );
}
