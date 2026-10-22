import { projectFileName } from "@shared/project-file";
import {
  IconAlertTriangle,
  IconDownload,
  IconFile,
  IconFrame,
  IconInfoCircle,
  IconPhoto,
} from "@tabler/icons-react";
import { cn } from "cn";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useAuth } from "react-oidc-context";
import { toast } from "sonner";
import { useApi } from "@/api/ApiProvider";
import { useExportSummary } from "@/api/queries";
import type { Component, Project, StylePresetRecord } from "@/api/types";
import { componentIndex } from "@/canvas/components";
import { useExportPrefs } from "@/canvas/export-prefs";
import {
  EXPORT_MAX_SIDE,
  type ExportOutput,
  exportOutput,
  formatPixels,
} from "@/canvas/export-size";
import { formatLabel, frameOrientation, parseOrientation, parseSheetFormat } from "@/canvas/frames";
import { reducedNote, ScalePicker } from "@/canvas/PngExport";
import { placedReadingOrder } from "@/canvas/reading-order";
import { parseStyleObject } from "@/canvas/style";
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
import { canSaveToFile, download, fileSink, pickSaveFile } from "@/lib/download";
import { toastError } from "@/lib/notify";
import { plural } from "@/lib/plural";
import { ArchiveTooLarge, memorySink } from "@/lib/stored-zip";
import {
  ARCHIVE_MEMORY_LIMIT,
  archiveEstimate,
  archiveOutgrewText,
  archiveTooLargeText,
  formatBytes,
  progressLabel,
  progressShare,
} from "./archive-pages";
import { type ArchiveProgress, buildPngArchive } from "./png-archive";

export { formatBytes };

type Kind = "file" | "png";

// What a running export is doing: drawing the pictures (or fetching the
// project file); stopping — «Остановить» pressed, what was written being
// dropped and the picture in flight finishing; saving — the archive is
// whole and being put in its file, too late to stop.
type Phase = "working" | "stopping" | "saving";

const ZIP_FILE = { description: "ZIP-архив", mime: "application/zip", extension: ".zip" };

const isAbortError = (error: unknown) =>
  error instanceof DOMException && error.name === "AbortError";

// «Экспорт» (the canvas toolbar's button, the project menu, the page panel;
// the design's pop-export and 1.9): the .scribble project file (to import
// here or elsewhere) or a ZIP of PNGs, one per frame. `pageId`: the page open
// in the project — the file offers it alone («Только …»), the pictures list
// its frames first (every page's frames are listed, all ticked).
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
  // What the pictures take: frame ids, and `page:<id>` for a page without
  // frames (drawn whole). null until something is unticked: everything.
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  // The pictures' scale, remembered in this browser (the canvas' «PNG» too).
  const scale = useExportPrefs((prefs) => prefs.scale);
  const setScale = useExportPrefs((prefs) => prefs.setScale);
  // What is being exported right now, and how far it is.
  const [running, setRunning] = useState<Kind | null>(null);
  const [phase, setPhase] = useState<Phase | null>(null);
  const busy = running !== null;
  const [progress, setProgress] = useState<ArchiveProgress | null>(null);
  const abort = useRef<AbortController | null>(null);
  const savingHint = useId();

  // A fresh dialog each time it opens.
  useEffect(() => {
    if (open) {
      setKind("file");
      setScope("all");
      setIcons(true);
      setStyles(true);
      setPicked(null);
      setProgress(null);
    }
  }, [open]);

  const pages = summary.data?.pages ?? project.pages.map((page) => ({ ...page, bytes: 0 }));
  const current = pages.find((page) => page.id === pageId);
  // Frames from the summary (fresh), else from the project's thumbnails.
  // In reading order, as the page panel lists them (thumbnails stored
  // without places keep their z-order).
  const framesOf = (page: (typeof pages)[number]) => {
    const listed = project.pages.find((item) => item.id === page.id);
    const frames = "frames" in page && page.frames ? page.frames : (listed?.preview?.frames ?? []);
    return placedReadingOrder(frames);
  };
  // What a page's pictures are ticked by: its frames, or the page itself.
  const keysOf = (page: (typeof pages)[number]) => {
    const frames = framesOf(page);
    return frames.length > 0 ? frames.map((frame) => frame.id) : [`page:${page.id}`];
  };
  const isPicked = (key: string) => !picked || picked.has(key);
  // The file: every page or the open one; the pictures: the pages with
  // something ticked.
  const chosen =
    kind === "png"
      ? pages.filter((page) => keysOf(page).some((key) => isPicked(key)))
      : scope === "page" && current
        ? [current]
        : pages;
  const chosenPages = chosen.map((page) => ({
    id: page.id,
    name: page.name,
    preview: {
      frames: framesOf(page).filter((frame) => isPicked(frame.id)),
    },
  }));
  // The pictures' list: the open page first.
  const listed = current ? [current, ...pages.filter((page) => page !== current)] : pages;
  // A frame's picture at the scale: about its size (its content, cropped).
  const pictureOf = (frame: { width?: number; height?: number }) =>
    frame.width && frame.height
      ? exportOutput({ x: 0, y: 0, width: frame.width, height: frame.height }, scale)
      : null;
  // Every picture the archive will have (null: a page without frames, drawn
  // whole, of a size not known before).
  const pictures = chosenPages.flatMap((page) => {
    const list = page.preview?.frames ?? [];
    if (list.length === 0) return [null];
    return list.map(pictureOf);
  });
  const frames = pictures.length;
  // Too big for where it goes: Chromium writes it to a file as it is made
  // (ZIP's 4 GB), other browsers build it in memory (ARCHIVE_MEMORY_LIMIT).
  const archiveBytes = archiveEstimate(pictures);
  const tooLarge =
    kind === "png" ? archiveTooLargeText(archiveBytes, { toFile: canSaveToFile(), scale }) : null;
  const reduced = chosenPages
    .flatMap((page) => page.preview?.frames ?? [])
    .filter((frame) => pictureOf(frame)?.reduced).length;
  const toggle = (keys: readonly string[], on: boolean) =>
    setPicked((before) => {
      const next = new Set(
        before ?? pages.flatMap((page) => keysOf(page).filter((key) => isPicked(key))),
      );
      for (const key of keys) {
        if (on) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  const fileName =
    kind === "file"
      ? projectFileName(project.name)
      : projectFileName(project.name, ".zip").replace(/\.zip$/, "-png.zip");
  // JSON compresses to about a third; icons are kept as they are.
  const estimate =
    chosen.reduce((sum, page) => sum + page.bytes, 0) * 0.35 +
    (icons ? (summary.data?.icons.bytes ?? 0) : 0);

  // «Остановить» (closing the dialog too): the pictures stop — «Отменяется…»
  // while what was written is dropped (a file picked to be replaced keeps
  // what it had) and the picture being drawn finishes, then the dialog is as
  // before —, a project file's request is cancelled (the server ends its
  // worker); nothing is downloaded. Once the archive's file is being saved
  // it is too late: the export goes on to its end and says how it went.
  const stop = () => {
    setPhase((current) => (current === "working" ? "stopping" : current));
    abort.current?.abort();
  };

  const close = (next: boolean) => {
    if (!next && abort.current) stop();
    onOpenChange(next);
  };

  // The PNG archive: in Chromium straight into the file the user picks (asked
  // first, while the click still counts), so only the picture being added is
  // held; elsewhere — or when the browser refuses to ask — built in memory
  // within ARCHIVE_MEMORY_LIMIT and downloaded. What to say when it is done;
  // null when «Save as» was cancelled (nothing happens).
  const savePictures = async (signal: AbortSignal): Promise<string | null> => {
    let file: FileSystemFileHandle | null;
    try {
      file = await pickSaveFile(fileName, ZIP_FILE);
    } catch (error) {
      if (isAbortError(error)) return null;
      throw error;
    }
    // The picker refused after all: the memory's limit applies.
    const tooBig = file ? null : archiveTooLargeText(archiveBytes, { toFile: false, scale });
    if (tooBig) throw new Error(tooBig);
    // For the stamps and legends: the project's sheets (from the thumbnails)
    // and named styles. Pages are opened one at a time, only to be drawn.
    const presets = await api.get<StylePresetRecord[]>(`/projects/${project.id}/presets`);
    // Instances are drawn as their components' masters.
    const components = await api.get<Component[]>(`/projects/${project.id}/components`);
    signal.throwIfAborted();
    const options = {
      pages: chosen,
      project: {
        name: project.name,
        pages: project.pages.map((page) => ({
          id: page.id,
          frames: (page.preview?.frames ?? []).map(({ id, name }) => ({ id, name })),
        })),
      },
      presets: presets.map((preset) => ({
        id: preset.id,
        name: preset.name,
        style: parseStyleObject(preset.style),
      })),
      components: componentIndex(components),
      stickers,
      scale,
      frames: new Set(
        chosenPages.flatMap((page) => (page.preview?.frames ?? []).map((frame) => frame.id)),
      ),
      token: () => tokenRef.current,
      // Stopped: the icons still loading are dropped.
      loadAsset: (id: string) => api.getBlob(`/projects/${project.id}/assets/${id}`, signal),
      onProgress: (next: ArchiveProgress) => {
        if (!signal.aborted) setProgress(next);
      },
      onSaving: () => setPhase("saving"),
      signal,
    };
    if (file) {
      await buildPngArchive({ ...options, sink: await fileSink(file) });
      return `Сохранено: ${file.name}`;
    }
    const archive = await buildPngArchive({
      ...options,
      sink: memorySink(),
      limit: ARCHIVE_MEMORY_LIMIT,
    });
    download(archive, fileName);
    return `Готово: ${fileName}`;
  };

  // The project file, downloaded. Stopped or closed: the request goes, and
  // the server ends its worker.
  const saveProjectFile = async (signal: AbortSignal): Promise<string> => {
    const params = new URLSearchParams();
    if (scope === "page" && current) params.set("page", current.id);
    if (!icons) params.set("icons", "0");
    if (!styles) params.set("styles", "0");
    const query = params.size > 0 ? `?${params}` : "";
    download(await api.getBlob(`/projects/${project.id}/export${query}`, signal), fileName);
    return `Готово: ${fileName}`;
  };

  const run = async () => {
    const controller = new AbortController();
    abort.current = controller;
    setRunning(kind);
    setPhase("working");
    try {
      const done =
        kind === "file"
          ? await saveProjectFile(controller.signal)
          : await savePictures(controller.signal);
      // «Save as» cancelled: the dialog is as before, quietly.
      if (done === null) return;
      toast.success(done);
      onOpenChange(false);
    } catch (error) {
      // Stopped (or the dialog closed) before it was done: the dialog is as
      // before, quietly. A PNG archive stopped too late — while its file was
      // being saved — went on: it is done, or it failed and says so.
      const stopped =
        controller.signal.aborted && (kind === "file" || error === controller.signal.reason);
      if (!stopped && error instanceof ArchiveTooLarge) {
        toast.error("Не удалось экспортировать проект", {
          description: archiveOutgrewText(error, scale),
        });
      } else if (!stopped) {
        toastError(error, "Не удалось экспортировать проект");
      }
    } finally {
      if (abort.current === controller) {
        setRunning(null);
        setPhase(null);
        setProgress(null);
        abort.current = null;
      }
    }
  };

  // What the footer says while the export runs (null: the file's name and
  // size, as before it).
  const status =
    phase === "stopping"
      ? "Отменяется…"
      : phase === "saving"
        ? "Сохраняю файл…"
        : progress && progressLabel(progress);

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto_auto] gap-0 p-0 sm:max-w-[520px]">
        <DialogHeader className="gap-1 px-5 pt-5 pr-12">
          <DialogTitle className="font-semibold text-[17px]">Экспорт «{project.name}»</DialogTitle>
          <DialogDescription className="text-[13px]">
            {kind === "file"
              ? "Файл проекта можно импортировать в scribble у себя или у коллеги"
              : "Каждый фрейм — отдельная картинка, как лист при печати"}
          </DialogDescription>
        </DialogHeader>
        {/* Scrolls when there are many frames; left alone while exporting. */}
        <div
          inert={busy}
          className={cn(
            "flex min-h-0 flex-col gap-4 overflow-y-auto px-5 pt-4",
            busy && "opacity-60",
          )}
        >
          <fieldset aria-label="Что экспортировать" className="m-0 flex gap-2.5 border-0 p-0">
            <KindCard
              selected={kind === "file"}
              onSelect={() => setKind("file")}
              icon={<Icon icon={IconFile} />}
              title="Файл проекта"
              description={
                kind === "file"
                  ? ".scribble — страницы, фреймы, стили и иконки. Можно редактировать после импорта."
                  : ".scribble — страницы, фреймы, стили и иконки."
              }
            />
            <KindCard
              selected={kind === "png"}
              onSelect={() => setKind("png")}
              icon={<Icon icon={IconPhoto} />}
              title="Изображения PNG"
              description={
                kind === "file"
                  ? "ZIP-архив, по файлу на каждый фрейм. Для документов и печати."
                  : "ZIP-архив, по файлу на каждый фрейм."
              }
            />
          </fieldset>
          {kind === "file" && (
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
          )}
          {/* The pictures: every page's frames (a page without any: the page
              itself), the open page first, ticked one by one; a long list
              scrolls on its own, so the scale and the stickers stay in view
              (the design's 1.9). */}
          {kind !== "file" && (
            <div className="-mx-1 flex max-h-[min(42dvh,340px)] flex-col gap-4 overflow-y-auto px-1">
              {listed.map((page) => {
                const frames = framesOf(page);
                const keys = keysOf(page);
                const all = keys.every((key) => isPicked(key));
                return (
                  <div key={page.id} className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-muted-foreground text-xs">
                        {frames.length > 0 ? `Фреймы на «${page.name}»` : `Страница «${page.name}»`}
                      </span>
                      {frames.length > 1 && (
                        <button
                          type="button"
                          className="font-medium text-ring text-xs hover:underline"
                          onClick={() => toggle(keys, !all)}
                        >
                          {all ? "Снять все" : "Выбрать все"}
                        </button>
                      )}
                    </div>
                    {frames.length > 0 ? (
                      frames.map((frame) => (
                        <PictureRow
                          key={frame.id}
                          checked={isPicked(frame.id)}
                          onChange={(on) => toggle([frame.id], on)}
                          icon={IconFrame}
                          name={frame.name}
                        >
                          <FrameSheet frame={frame} picture={pictureOf(frame)} />
                        </PictureRow>
                      ))
                    ) : (
                      <PictureRow
                        checked={isPicked(`page:${page.id}`)}
                        onChange={(on) => toggle([`page:${page.id}`], on)}
                        icon={IconFile}
                        name="Вся страница"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {kind !== "file" && reduced > 0 && (
            <p className="flex items-start gap-1.5 text-warning text-xs leading-snug">
              <Icon icon={IconAlertTriangle} className="mt-px size-3.5 shrink-0" />
              {reduced}{" "}
              {plural(reduced, ["фрейм уменьшен", "фрейма уменьшены", "фреймов уменьшены"])} до{" "}
              {EXPORT_MAX_SIDE} px по длинной стороне
            </p>
          )}
          {kind !== "file" && (
            <div className="flex items-center gap-2.5">
              <span className="w-15 flex-none text-muted-foreground text-xs">Масштаб</span>
              <ScalePicker value={scale} onChange={setScale} className="flex-1" />
            </div>
          )}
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
        {/* Under the list, always in view: why it cannot be exported. */}
        {tooLarge && (
          <p
            role="alert"
            className="mx-5 mt-4 flex items-start gap-1.5 text-destructive text-xs leading-snug"
          >
            <Icon icon={IconAlertTriangle} className="mt-px size-3.5 shrink-0" />
            {tooLarge}
          </p>
        )}
        {/* Saving the archive's file: why «Остановить» no longer works. */}
        {phase === "saving" && (
          <p
            id={savingHint}
            className="mx-5 mt-4 flex items-start gap-1.5 text-muted-foreground text-xs leading-snug"
          >
            <Icon icon={IconInfoCircle} className="mt-px size-3.5 shrink-0" />
            Архив собран и сохраняется в файл — остановить уже нельзя.
          </p>
        )}
        <DialogFooter
          className={cn(
            "mx-0 mb-0 flex-row items-center gap-2 bg-transparent px-5 py-3 sm:justify-start",
            tooLarge || phase === "saving" ? "mt-1" : "mt-4",
          )}
        >
          <span className="flex min-w-0 flex-1 gap-1 whitespace-nowrap font-mono text-muted-foreground text-xs">
            {status ? (
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                {/* Sans: the whole «Страница 2 из 5 · фрейм 3 из 8» fits. */}
                <span className="truncate font-sans tabular-nums" aria-live="polite">
                  {status}
                </span>
                {phase !== "stopping" && progress && (
                  <progress
                    aria-label="Готовность архива"
                    max={1}
                    value={phase === "saving" ? 1 : progressShare(progress)}
                    className="h-1 w-full appearance-none overflow-hidden rounded-full bg-muted [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary [&::-webkit-progress-value]:transition-[width]"
                  />
                )}
              </span>
            ) : kind === "file" ? (
              <>
                {/* The name gives way first: the size stays. */}
                <span className="min-w-0 truncate">{fileName}</span>
                <span className="shrink-0">· ≈ {formatBytes(estimate)}</span>
              </>
            ) : (
              <span className="truncate" title={fileName}>
                {frames} PNG · {scale}× · ≈ {formatBytes(archiveBytes)}
              </span>
            )}
          </span>
          {running ? (
            <Button
              variant="outline"
              disabled={phase !== "working"}
              aria-describedby={phase === "saving" ? savingHint : undefined}
              onClick={stop}
            >
              Остановить
            </Button>
          ) : (
            <Button variant="outline" onClick={() => close(false)}>
              Отмена
            </Button>
          )}
          <Button
            disabled={
              busy || summary.isPending || (kind === "png" && (frames === 0 || tooLarge !== null))
            }
            onClick={() => void run()}
          >
            {busy ? (
              <Spinner data-icon="inline-start" />
            ) : (
              kind === "file" && <Icon icon={IconDownload} data-icon="inline-start" />
            )}
            {kind === "file" ? "Экспортировать" : "Скачать ZIP"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// A frame's sheet: its format («A3 · альбом», «Свой размер») and its size
// on the canvas («1587 × 1123»); marked when its picture at the scale has to
// be reduced (the tooltip says to what).
function FrameSheet({
  frame,
  picture,
}: {
  frame: { width?: number; height?: number; format?: string; orientation?: string };
  picture: ExportOutput | null;
}) {
  const format = parseSheetFormat(frame.format);
  const orientation =
    parseOrientation(frame.orientation) ??
    frameOrientation({ width: frame.width ?? 1, height: frame.height ?? 1, format });
  return (
    <>
      <span className="flex-none whitespace-nowrap text-[11.5px] text-muted-foreground">
        {formatLabel(format, orientation)}
      </span>
      {frame.width && frame.height ? (
        <span
          title={
            picture?.reduced
              ? reducedNote(picture)
              : picture
                ? `Картинка ≈ ${formatPixels(picture)}`
                : undefined
          }
          className={cn(
            "flex w-[86px] flex-none items-center justify-end gap-1 whitespace-nowrap font-mono text-[11px] tabular-nums",
            picture?.reduced ? "text-warning" : "text-muted-foreground",
          )}
        >
          {picture?.reduced && <Icon icon={IconAlertTriangle} className="size-3 flex-none" />}
          {Math.round(frame.width)} × {Math.round(frame.height)}
        </span>
      ) : null}
    </>
  );
}

// A picture the archive may take: a 34 px row, tinted while ticked — the
// box, the frame's (or page's) icon, its name, then its sheet.
function PictureRow({
  checked,
  onChange,
  icon,
  name,
  children,
}: {
  checked: boolean;
  onChange(checked: boolean): void;
  icon: typeof IconFrame;
  name: string;
  children?: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the checkbox is inside
    <label
      className={cn(
        "flex h-[34px] flex-none cursor-pointer items-center gap-2.5 rounded-lg px-2 text-[13px]",
        checked && "bg-muted",
      )}
    >
      <Checkbox checked={checked} onCheckedChange={(next) => onChange(next === true)} />
      <Icon icon={icon} className="size-3.5 flex-none text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate" title={name}>
        {name}
      </span>
      {children}
    </label>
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
