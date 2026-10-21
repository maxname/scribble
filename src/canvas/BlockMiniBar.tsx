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
import { Icon } from "@/components/icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AlignOp } from "./align";
import { type ConvertKind, convertBlocked, isConvertBlockType, unitsLabel } from "./convert";
import type { CanvasEditor, Selection } from "./editor";
import { AssetImage, IconPicker, useUploadPicker } from "./IconLibrary";
import { constrainOverlay } from "./overlay-placement";
import { ShapeFormField } from "./ShapeFormField";
import { matchesPreset, PresetGrid } from "./StylePanel";
import { BUILT_IN_PRESETS, resolveColor, toCss } from "./style";

// An open menu marks its button (the spec's «активная кнопка с открытым меню»).
const button =
  "flex h-7 min-w-7 items-center justify-center gap-1.25 rounded-md px-1.75 text-[12.5px] text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 aria-expanded:bg-primary/13 aria-expanded:text-primary";

const Chevron = () => (
  <Icon icon={IconChevronDown} className="size-2.5 flex-none text-muted-foreground" />
);
const Divider = () => <span aria-hidden className="mx-0.5 h-4.5 w-px flex-none bg-border" />;

// Keeps a bar over the selection's top-left, placed again whenever the
// canvas is drawn (pan, zoom, the selection moved), hidden while something
// is dragged.
function useOverSelection(editor: CanvasEditor) {
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const place = () => {
      const box = editor.selectionScreenBox();
      const bar = barRef.current;
      const host = bar?.offsetParent;
      if (box && bar && host instanceof HTMLElement) {
        const { x, y } = constrainOverlay(
          { x: box.x, y: box.y - bar.offsetHeight - 10 },
          { width: bar.offsetWidth, height: bar.offsetHeight },
          { width: host.clientWidth, height: host.clientHeight },
        );
        bar.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        bar.style.visibility = editor.busy ? "hidden" : "visible";
      }
    };
    place();
    return editor.onFrame(place);
  }, [editor]);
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
  onSaveComponent?: () => void;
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
      <MoreMenu editor={editor} onSaveComponent={onSaveComponent} />
    </div>
  );
}

// «⋯»: the rest of what the selection can do (several units: grouping too).
function MoreMenu({
  editor,
  group = false,
  onSaveComponent,
}: {
  editor: CanvasEditor;
  group?: boolean;
  onSaveComponent?: () => void;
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
const CONVERSIONS: { kind: ConvertKind; name: string; hint: string }[] = [
  { kind: "sequence", name: "Последовательность", hint: "блоки → участники, связи → сообщения" },
  { kind: "mindmap", name: "Карта мыслей", hint: "верхний блок — корень, связи — ветки" },
  { kind: "datamodel", name: "Модель данных", hint: "таблицы → модель данных" },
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
  const barRef = useOverSelection(editor);
  const blocks = selection.kinds.filter(isConvertBlockType).length;
  return (
    <div ref={barRef} role="toolbar" aria-label="Действия с выделением" className={barClass}>
      <span className="flex-none px-1.75 text-[12.5px] text-muted-foreground tabular-nums">
        {unitsLabel(selection.shapes, selection.kinds)}
      </span>
      <Divider />
      <button type="button" className={button} onClick={() => editor.wrapInContainer()}>
        В контейнер
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<button type="button" className={button} />}>
          Превратить
          <Chevron />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={8} className="w-80">
          {CONVERSIONS.map(({ kind, name, hint }) => {
            const reason = convertBlocked(
              kind,
              blocks,
              selection.kinds.filter((type) => type === "table").length,
            );
            return (
              <DropdownMenuItem
                key={kind}
                disabled={reason !== null}
                className="flex-col items-start gap-0 py-1.5 data-disabled:opacity-45"
                onClick={() => editor.convertSelection(kind)}
              >
                <span>{name}</span>
                <span className="w-full truncate text-muted-foreground text-xs">
                  {reason ?? hint}
                </span>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger render={<button type="button" className={button} />}>
          Выровнять
          <Chevron />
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
      <Divider />
      <MoreMenu editor={editor} group />
    </div>
  );
}
