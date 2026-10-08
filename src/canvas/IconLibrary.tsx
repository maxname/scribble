// The project's image library (icons inside shapes): thumbnails, upload,
// picking icons for the selected shapes, dragging them onto the canvas.
import { IconPhotoPlus, IconPlus, IconSearch, IconUpload, IconX } from "@tabler/icons-react";
import { cn } from "cn";
import { type ReactNode, useRef, useState } from "react";
import { toast } from "sonner";
import { useAssets, useAssetUrl, useDeleteAsset, useUploadAssets } from "@/api/queries";
import type { AssetRecord } from "@/api/types";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { toastError } from "@/lib/notify";

// Drag payload: an asset id dropped onto a shape on the canvas.
export const ASSET_DRAG_TYPE = "application/x-scribble-asset";

const ACCEPT = "image/png,image/svg+xml";

// The sidebar's «Иконки проекта» section, where images are managed.
export const PROJECT_ICONS_ID = "project-icons";

export function AssetImage({
  projectId,
  assetId,
  className,
}: {
  projectId: string;
  assetId: string;
  className?: string;
}) {
  const url = useAssetUrl(projectId, assetId);
  return url ? (
    <img src={url} alt="" draggable={false} className={cn("object-contain", className)} />
  ) : (
    <Skeleton className={className} />
  );
}

// A hidden file input and a button that opens it; uploads what was chosen.
export function useUploadPicker(projectId: string, onUploaded?: (records: AssetRecord[]) => void) {
  const mutation = useUploadAssets(projectId);
  const input = useRef<HTMLInputElement>(null);
  const upload = (files: File[]) => {
    if (files.length === 0) {
      return;
    }
    mutation.mutate(files, {
      onSuccess: (records) => {
        toast.success(records.length === 1 ? "Картинка загружена" : `Загружено: ${records.length}`);
        onUploaded?.(records);
      },
      onError: (error) => toastError(error, "Не удалось загрузить картинку"),
    });
  };
  const element: ReactNode = (
    <input
      ref={input}
      type="file"
      accept={ACCEPT}
      multiple
      hidden
      onChange={(event) => {
        const files = [...(event.target.files ?? [])];
        event.target.value = ""; // the same file can be chosen again
        upload(files);
      }}
    />
  );
  return { element, open: () => input.current?.click(), upload, pending: mutation.isPending };
}

// Library thumbnails in a grid. `onPick`: click adds (picker); `draggable`:
// thumbnails can be dragged onto shapes; `onDelete`: a delete button on hover.
function LibraryGrid({
  projectId,
  assets,
  picked = [],
  onPick,
  draggable,
  onDelete,
  compact,
}: {
  projectId: string;
  assets: AssetRecord[];
  compact?: boolean;
  picked?: readonly string[];
  onPick?(asset: AssetRecord): void;
  draggable?: boolean;
  onDelete?(asset: AssetRecord): void;
}) {
  return (
    <ul className={cn("grid gap-1", compact ? "grid-cols-6" : "grid-cols-5")}>
      {assets.map((asset) => (
        <li key={asset.id} className="group/asset relative">
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={asset.name}
                  aria-pressed={onPick ? picked.includes(asset.id) : undefined}
                  draggable={draggable}
                  onDragStart={(event) => {
                    event.dataTransfer.setData(ASSET_DRAG_TYPE, asset.id);
                    event.dataTransfer.effectAllowed = "copy";
                  }}
                  onClick={() => onPick?.(asset)}
                  className={cn(
                    "flex w-full items-center justify-center border p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
                    compact
                      ? "h-8.5 rounded-[7px] bg-card hover:border-input"
                      : "aspect-square rounded-md bg-background hover:bg-muted",
                    picked.includes(asset.id) && "border-primary bg-muted",
                    draggable && "cursor-grab",
                  )}
                />
              }
            >
              <AssetImage
                projectId={projectId}
                assetId={asset.id}
                className={compact ? "size-5" : "size-6"}
              />
            </TooltipTrigger>
            <TooltipContent>{asset.name}</TooltipContent>
          </Tooltip>
          {onDelete && (
            <button
              type="button"
              aria-label={`Удалить ${asset.name}`}
              onClick={() => onDelete(asset)}
              className="absolute -top-1 -right-1 hidden size-4 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm group-hover/asset:flex hover:text-destructive"
            >
              <Icon icon={IconX} className="size-3" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

// The icons of the selected shapes in the properties panel: remove one,
// add from the library (or upload new ones, which are added right away).
export function ShapeIcons({
  projectId,
  ids,
  onChange,
  disabled,
}: {
  projectId: string;
  ids: readonly string[];
  onChange(ids: string[]): void;
  disabled?: boolean;
}) {
  const assets = useAssets(projectId);
  const known = new Set((assets.data ?? []).map((asset) => asset.id));
  const add = (added: readonly string[]) =>
    onChange([...ids, ...added.filter((id) => !ids.includes(id))]);
  const picker = useUploadPicker(projectId, (records) => add(records.map((record) => record.id)));

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {ids.map((id) => (
        <div key={id} className="group/icon relative">
          <div className="flex size-8 items-center justify-center rounded-lg border bg-card p-1">
            {assets.isPending || known.has(id) ? (
              <AssetImage projectId={projectId} assetId={id} className="size-5" />
            ) : (
              <span
                title="Картинка удалена из библиотеки"
                className="text-xs text-muted-foreground"
              >
                ?
              </span>
            )}
          </div>
          {!disabled && (
            <button
              type="button"
              aria-label="Убрать иконку"
              onClick={() => onChange(ids.filter((other) => other !== id))}
              className="absolute -top-1 -right-1 hidden size-4 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm group-hover/icon:flex hover:text-destructive"
            >
              <Icon icon={IconX} className="size-3" />
            </button>
          )}
        </div>
      ))}
      <Popover>
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label="Добавить иконку"
              className="border border-input border-dashed text-muted-foreground hover:border-ring/60 aria-expanded:border-ring aria-expanded:bg-primary/10 aria-expanded:text-primary"
              disabled={disabled}
            />
          }
        >
          <Icon icon={IconPlus} />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-75 gap-0 overflow-hidden p-0">
          <IconPicker
            projectId={projectId}
            picked={ids}
            onToggle={(asset) =>
              ids.includes(asset.id)
                ? onChange(ids.filter((id) => id !== asset.id))
                : add([asset.id])
            }
            picker={picker}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

// The library in the project sidebar: drag a thumbnail onto a shape to add it;
// editors upload and delete.
export function IconLibrarySection({
  projectId,
  canEdit,
}: {
  projectId: string;
  canEdit: boolean;
}) {
  const assets = useAssets(projectId);
  const deleteAsset = useDeleteAsset(projectId);
  const [deleting, setDeleting] = useState<AssetRecord | null>(null);
  const picker = useUploadPicker(projectId);

  return (
    <>
      {assets.isPending ? (
        <Skeleton className="my-1 h-8" />
      ) : assets.data?.length ? (
        <div className="px-1 pt-0.5">
          <LibraryGrid
            projectId={projectId}
            assets={assets.data}
            compact
            draggable={canEdit}
            onDelete={canEdit ? setDeleting : undefined}
          />
        </div>
      ) : (
        <p className="px-1 py-1 text-[13px] text-muted-foreground">
          Картинок пока нет. Загрузите PNG или SVG и перетащите на блок.
        </p>
      )}
      {canEdit && (
        <button
          type="button"
          disabled={picker.pending}
          onClick={picker.open}
          className="mx-1 mt-2 flex h-8 w-[calc(100%-0.5rem)] items-center justify-center gap-1.5 rounded-lg border border-input border-dashed text-[13px] text-muted-foreground outline-none transition-colors hover:border-ring/60 hover:bg-card hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
        >
          <Icon icon={IconPhotoPlus} className="size-4" />
          Загрузить
        </button>
      )}
      {picker.element}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Удалить «${deleting?.name ?? ""}»?`}
        description="Картинка исчезнет из библиотеки и из всех блоков, где она стоит."
        confirmLabel="Удалить"
        destructive
        onConfirm={() => {
          const asset = deleting;
          setDeleting(null);
          if (asset) {
            deleteAsset.mutate(asset.id, {
              onSuccess: () => toast.success(`«${asset.name}» удалена`),
              onError: (error) => toastError(error, "Не удалось удалить картинку"),
            });
          }
        }}
      />
    </>
  );
}

// The «+» popover of a shape's icons: pick from the project library (search
// by name; click toggles) or upload new images, which are added right away.
function IconPicker({
  projectId,
  picked,
  onToggle,
  picker,
}: {
  projectId: string;
  picked: readonly string[];
  onToggle(asset: AssetRecord): void;
  picker: ReturnType<typeof useUploadPicker>;
}) {
  const assets = useAssets(projectId);
  const [tab, setTab] = useState<"library" | "upload">(
    assets.data && assets.data.length === 0 ? "upload" : "library",
  );
  const [query, setQuery] = useState("");
  const [dragging, setDragging] = useState(false);
  const needle = query.trim().toLocaleLowerCase();
  const found = (assets.data ?? []).filter((asset) =>
    asset.name.toLocaleLowerCase().includes(needle),
  );
  const tabClass =
    "flex flex-1 items-center justify-center gap-1.5 rounded-md text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-selected:bg-card aria-selected:font-medium aria-selected:text-foreground aria-selected:shadow-control";

  return (
    <>
      <div className="flex flex-col gap-2.5 px-3 pt-3 pb-2.5">
        <div
          role="tablist"
          aria-label="Иконки"
          className="flex h-8 gap-0.5 rounded-lg bg-muted p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "library"}
            className={tabClass}
            onClick={() => setTab("library")}
          >
            Библиотека
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "upload"}
            className={tabClass}
            onClick={() => setTab("upload")}
          >
            <Icon icon={IconUpload} className="size-3.5" />
            Загрузить
          </button>
        </div>
        {tab === "library" && (
          <InputGroup>
            <InputGroupAddon>
              <Icon icon={IconSearch} />
            </InputGroupAddon>
            <InputGroupInput
              aria-label="Поиск иконок"
              placeholder="Поиск иконок"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </InputGroup>
        )}
      </div>
      {tab === "library" ? (
        <div className="flex max-h-72 flex-col overflow-y-auto">
          <span className="px-3 text-[11px] text-muted-foreground">
            Иконки проекта ·{" "}
            {needle ? `${found.length} из ${assets.data?.length ?? 0}` : (assets.data?.length ?? 0)}
          </span>
          {assets.isPending ? (
            <Skeleton className="mx-3 my-2 h-10" />
          ) : found.length > 0 ? (
            <ul className="grid grid-cols-6 gap-1 px-3 pt-2 pb-3">
              {found.map((asset) => {
                const on = picked.includes(asset.id);
                return (
                  <li key={asset.id}>
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <button
                            type="button"
                            aria-label={asset.name}
                            aria-pressed={on}
                            onClick={() => onToggle(asset)}
                            className={cn(
                              "flex h-10 w-full items-center justify-center rounded-lg outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50",
                              on && "bg-primary/10 ring-[1.5px] ring-ring hover:bg-primary/10",
                            )}
                          />
                        }
                      >
                        <AssetImage projectId={projectId} assetId={asset.id} className="size-5.5" />
                      </TooltipTrigger>
                      <TooltipContent>{asset.name}</TooltipContent>
                    </Tooltip>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-3 pt-2 pb-3 text-[13px] text-muted-foreground">
              {needle ? "Ничего не найдено." : "В библиотеке проекта пока нет картинок."}
            </p>
          )}
        </div>
      ) : (
        <div className="px-3 pb-3">
          <button
            type="button"
            disabled={picker.pending}
            onClick={picker.open}
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes("Files")) {
                event.preventDefault();
                setDragging(true);
              }
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              picker.upload([...event.dataTransfer.files]);
              setTab("library");
            }}
            className={cn(
              "flex h-32 w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-input border-dashed text-center text-[13px] text-muted-foreground outline-none hover:border-ring/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50",
              dragging && "border-ring bg-primary/5 text-foreground",
            )}
          >
            <Icon icon={IconPhotoPlus} className="size-5" />
            <span>Перетащите сюда PNG или SVG</span>
            <span className="font-medium text-primary">или выберите файлы</span>
          </button>
        </div>
      )}
      <div className="flex items-center justify-between border-t px-3 py-2 text-muted-foreground text-xs">
        <span>PNG или SVG, до 512 КБ</span>
        <button
          type="button"
          onClick={() =>
            document
              .getElementById(PROJECT_ICONS_ID)
              ?.scrollIntoView({ block: "nearest", behavior: "smooth" })
          }
          className="font-medium text-primary outline-none hover:underline focus-visible:underline"
        >
          Управлять
        </button>
      </div>
      {picker.element}
    </>
  );
}
