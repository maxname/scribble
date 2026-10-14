import { projectFileName } from "@shared/project-file";
import { IconDownload, IconFileZip, IconPhoto } from "@tabler/icons-react";
import { cn } from "cn";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useAuth } from "react-oidc-context";
import { toast } from "sonner";
import { useApi } from "@/api/ApiProvider";
import { useExportSummary } from "@/api/queries";
import type { Project } from "@/api/types";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { download } from "@/lib/download";
import { toastError } from "@/lib/notify";
import { type ArchiveProgress, buildPngArchive } from "./png-archive";

type Kind = "file" | "png";

// "640 КБ", "1,2 МБ".
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
  }
  return `${(bytes / 1024 / 1024).toLocaleString("ru", { maximumFractionDigits: 1 })} МБ`;
}

// «Экспорт»: the .scribble project file (to import here or elsewhere) or a
// ZIP of PNGs, one per frame. `pageId`: the page open in the project, offered
// as «Только …».
export function ExportDialog({
  project,
  pageId,
  open,
  onOpenChange,
}: {
  project: Project;
  pageId?: string;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const api = useApi();
  const auth = useAuth();
  const tokenRef = useRef(auth.user?.access_token ?? "");
  tokenRef.current = auth.user?.access_token ?? "";
  const summary = useExportSummary(project.id, open);
  const [kind, setKind] = useState<Kind>("file");
  const [scope, setScope] = useState<"all" | "page">("all");
  const [icons, setIcons] = useState(true);
  const [styles, setStyles] = useState(true);
  // Stickers are working notes: left out of the pictures unless asked.
  const [stickers, setStickers] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ArchiveProgress | null>(null);
  const abort = useRef<AbortController | null>(null);

  // A fresh dialog each time it opens.
  useEffect(() => {
    if (open) {
      setKind("file");
      setScope("all");
      setIcons(true);
      setStyles(true);
      setProgress(null);
    }
  }, [open]);

  const pages = summary.data?.pages ?? project.pages.map((page) => ({ ...page, bytes: 0 }));
  const current = pages.find((page) => page.id === pageId);
  const chosen = scope === "page" && current ? [current] : pages;
  const frames = project.pages
    .filter((page) => chosen.some((item) => item.id === page.id))
    .reduce((sum, page) => sum + Math.max(1, page.preview?.frames?.length ?? 0), 0);
  const fileName =
    kind === "file"
      ? projectFileName(project.name)
      : projectFileName(project.name, ".zip").replace(/\.zip$/, "-png.zip");
  // JSON compresses to about a third; icons are kept as they are.
  const estimate =
    chosen.reduce((sum, page) => sum + page.bytes, 0) * 0.35 +
    (icons ? (summary.data?.icons.bytes ?? 0) : 0);

  const close = (next: boolean) => {
    if (!next) {
      abort.current?.abort();
    }
    onOpenChange(next);
  };

  const run = async () => {
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    try {
      if (kind === "file") {
        const params = new URLSearchParams();
        if (scope === "page" && current) params.set("page", current.id);
        if (!icons) params.set("icons", "0");
        if (!styles) params.set("styles", "0");
        const query = params.size > 0 ? `?${params}` : "";
        const blob = await api.getBlob(`/projects/${project.id}/export${query}`);
        download(blob, fileName);
      } else {
        const blob = await buildPngArchive({
          pages: chosen,
          stickers,
          token: () => tokenRef.current,
          loadAsset: (id) => api.getBlob(`/projects/${project.id}/assets/${id}`),
          onProgress: setProgress,
          signal: controller.signal,
        });
        download(blob, fileName);
      }
      toast.success(`Готово: ${fileName}`);
      onOpenChange(false);
    } catch (error) {
      if (!controller.signal.aborted) {
        toastError(error, "Не удалось экспортировать проект");
      }
    } finally {
      setBusy(false);
      setProgress(null);
      abort.current = null;
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="gap-0 p-0 sm:max-w-[520px]">
        <DialogHeader className="gap-1 px-5 pt-5 pr-12">
          <DialogTitle className="font-semibold text-[17px]">Экспорт «{project.name}»</DialogTitle>
          <DialogDescription className="text-[13px]">
            Файл проекта можно импортировать в scribble у себя или у коллеги
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4 px-5 pt-4">
          <fieldset aria-label="Что экспортировать" className="m-0 flex gap-2.5 border-0 p-0">
            <KindCard
              selected={kind === "file"}
              onSelect={() => setKind("file")}
              icon={<Icon icon={IconFileZip} />}
              title="Файл проекта"
              description=".scribble — страницы, фреймы, стили и иконки. Можно редактировать после импорта."
            />
            <KindCard
              selected={kind === "png"}
              onSelect={() => setKind("png")}
              icon={<Icon icon={IconPhoto} />}
              title="Изображения PNG"
              description="ZIP-архив, по файлу на каждый фрейм. Для документов и печати."
            />
          </fieldset>
          <div className="flex flex-col gap-1.5">
            <span className="font-semibold text-muted-foreground text-xs">Страницы</span>
            <div className="flex h-8 gap-0.5 rounded-lg bg-muted p-0.5 text-[13px]">
              <ScopeButton selected={scope === "all"} onClick={() => setScope("all")}>
                Все · {pages.length}
              </ScopeButton>
              <ScopeButton
                selected={scope === "page"}
                disabled={!current}
                onClick={() => setScope("page")}
              >
                <span className="truncate">
                  Только «{current?.name ?? pages[0]?.name ?? "страница"}»
                </span>
              </ScopeButton>
            </div>
          </div>
          {kind !== "file" && (
            <div className="flex flex-col">
              <CheckRow checked={stickers} onChange={setStickers}>
                Стикеры и заметки агента
              </CheckRow>
            </div>
          )}
          {kind === "file" && (
            <div className="flex flex-col">
              <CheckRow checked={icons} onChange={setIcons}>
                Иконки проекта
                {summary.data &&
                  ` · ${summary.data.icons.count} шт.${summary.data.icons.count ? `, ${formatBytes(summary.data.icons.bytes)}` : ""}`}
              </CheckRow>
              <CheckRow checked={styles} onChange={setStyles}>
                Стили проекта
                {summary.data && ` · ${summary.data.presets + summary.data.colors}`}
              </CheckRow>
            </div>
          )}
        </div>
        <DialogFooter className="mx-0 mt-4 mb-0 flex-row items-center gap-2 bg-transparent px-5 py-3 sm:justify-start">
          <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground text-xs">
            {progress
              ? progress.frames > 0
                ? `Страница ${progress.page} из ${progress.pages} · фрейм ${progress.frame} из ${progress.frames}`
                : `Страница ${progress.page} из ${progress.pages}`
              : kind === "file"
                ? `${fileName} · ≈ ${formatBytes(estimate)}`
                : `${fileName} · ${frames} PNG`}
          </span>
          <Button variant="outline" onClick={() => close(false)}>
            Отмена
          </Button>
          <Button disabled={busy || summary.isPending} onClick={() => void run()}>
            {busy ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Icon icon={IconDownload} data-icon="inline-start" />
            )}
            Экспортировать
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function KindCard({
  selected,
  onSelect,
  icon,
  title,
  description,
}: {
  selected: boolean;
  onSelect(): void;
  icon: ReactNode;
  title: string;
  description: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex flex-1 flex-col gap-2 rounded-[10px] border p-3 text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
        selected ? "border-ring bg-ring/6 ring-1 ring-ring" : "hover:bg-muted/50",
      )}
    >
      <span className="flex items-center justify-between">
        <span
          className={cn(
            "flex size-7 items-center justify-center rounded-[7px] bg-muted [&_svg]:size-3.75",
            selected ? "text-primary" : "text-muted-foreground",
          )}
        >
          {icon}
        </span>
        <span
          aria-hidden
          className={cn(
            "size-4 rounded-full",
            selected ? "border-[5px] border-primary" : "border-[1.5px] border-input",
          )}
        />
      </span>
      <span className="font-semibold text-sm">{title}</span>
      <span className="text-muted-foreground text-xs leading-[1.4]">{description}</span>
    </button>
  );
}

function ScopeButton({
  selected,
  disabled,
  onClick,
  children,
}: {
  selected: boolean;
  disabled?: boolean;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex min-w-0 flex-1 items-center justify-center rounded-md px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50",
        selected
          ? "bg-card font-medium shadow-control"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function CheckRow({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange(checked: boolean): void;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the checkbox is inside
    <label className="flex h-7 cursor-pointer items-center gap-2.5 text-[13px]">
      <Checkbox checked={checked} onCheckedChange={(next) => onChange(next === true)} />
      {children}
    </label>
  );
}
