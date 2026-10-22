import { IconArrowUpRight, IconChevronDown, IconDots, IconPhoto } from "@tabler/icons-react";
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
import type { CanvasEditor, Selection } from "./editor";
import { AssetImage, IconPicker, useUploadPicker } from "./IconLibrary";
import { ShapeFormField } from "./ShapeFormField";
import { matchesPreset, PresetGrid } from "./StylePanel";
import { BUILT_IN_PRESETS, resolveColor, toCss } from "./style";

const button =
  "flex h-7 min-w-7 items-center justify-center gap-1.25 rounded-md px-1.75 text-[12.5px] text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 aria-expanded:bg-muted";

const Chevron = () => <Icon icon={IconChevronDown} className="size-2.5 text-muted-foreground" />;
const Divider = () => <span aria-hidden className="mx-0.5 h-4.5 w-px bg-border" />;

// The mini bar over a selected block (the design's 17.6): its form, colour
// (the style presets), icon, «Связь» (a line from it to the next block
// clicked) and «⋯» for the rest. It follows the block and keeps out of the
// way while something is dragged.
export function BlockMiniBar({
  editor,
  projectId,
  selection,
}: {
  editor: CanvasEditor;
  projectId: string;
  selection: Selection;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const [iconsOpen, setIconsOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const picker = useUploadPicker(projectId, (records) =>
    editor.setIcons([...selection.icons, ...records.map((record) => record.id)]),
  );
  const id = selection.ids[0] as string;

  // Placed again whenever the canvas is drawn (pan, zoom, the block moved).
  useEffect(() => {
    const place = () => {
      const box = editor.selectionScreenBox();
      const bar = barRef.current;
      if (box && bar) {
        bar.style.transform = `translate(${Math.round(box.x)}px, ${Math.round(Math.max(8, box.y - bar.offsetHeight - 10))}px)`;
        bar.style.visibility = editor.busy ? "hidden" : "visible";
      }
    };
    place();
    return editor.onFrame(place);
  }, [editor]);

  const { style } = selection;
  const current = BUILT_IN_PRESETS.find((preset) => matchesPreset(style, preset));
  const firstIcon = selection.icons[0];
  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label="Действия с блоком"
      className="absolute top-0 left-0 z-10 flex items-center gap-0.5 rounded-[10px] border bg-card p-0.75 shadow-toolbar"
    >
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
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<button type="button" aria-label="Ещё" className={cn(button, "px-1")} />}
        >
          <Icon icon={IconDots} className="size-3.75" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={8} className="min-w-52">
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
    </div>
  );
}
