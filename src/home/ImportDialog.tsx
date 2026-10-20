import {
  MAX_PROJECT_FILE_BYTES,
  PROJECT_FILE_EXTENSION,
  ProjectFileError,
  type ProjectFileSummary,
  readProjectArchive,
  summarizeProjectFile,
} from "@shared/project-file";
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCheck,
  IconCircleCheckFilled,
  IconFileZip,
  IconUpload,
} from "@tabler/icons-react";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { type DragEvent, type ReactNode, useId, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useApi } from "@/api/ApiProvider";
import { ApiError, localizeApiError } from "@/api/client";
import type { Project } from "@/api/types";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatBytes } from "@/project/ExportDialog";
import { useTabs } from "@/tabs/store";

// Russian plural: 1 страница, 2 страницы, 5 страниц.
export function plural(n: number, [one, few, many]: [string, string, string]): string {
  const ten = n % 10;
  const hundred = n % 100;
  const word =
    ten === 1 && hundred !== 11
      ? one
      : ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)
        ? few
        : many;
  return `${n} ${word}`;
}

const PAGES: [string, string, string] = ["страница", "страницы", "страниц"];
const FRAMES: [string, string, string] = ["фрейм", "фрейма", "фреймов"];
const ICONS: [string, string, string] = ["иконка", "иконки", "иконок"];

type ProgressLine =
  | { stage: "check" }
  | { stage: "icons" | "pages"; done: number; total: number }
  | { stage: "styles" }
  | {
      done: true;
      project: Project;
      pages: number;
      frames: number;
      icons: number;
      iconsReplaced: number;
    }
  | { error: { code: string; message: string; details?: Record<string, unknown> } };

type Stage = "check" | "icons" | "pages" | "styles";
const STAGES: Stage[] = ["check", "icons", "pages", "styles"];

type State =
  | { step: "pick"; dragging: string | null }
  | { step: "reading"; file: File; loaded: number }
  | { step: "ready"; file: File; summary: ProjectFileSummary; name: string }
  | {
      step: "importing";
      file: File;
      name: string;
      stage: Stage;
      counts: Partial<Record<"icons" | "pages", { done: number; total: number }>>;
    }
  | {
      step: "done";
      project: Project;
      pages: number;
      frames: number;
      icons: number;
      iconsReplaced: number;
    }
  | { step: "error"; file: File | null; message: string };

// Reads a chosen file with progress (big files take a moment).
function readFile(file: File, onProgress: (loaded: number) => void): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (event) => onProgress(event.loaded);
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

const BROKEN = "Файл повреждён или создан в несовместимой версии scribble. Проект не создан.";
const UNPACKED_TOO_LARGE = localizeApiError(413, "unpacked_too_large", "");
const TOO_NEW = "Файл сохранён более новой версией scribble — обновите страницу.";

// The file checked in the browser before anything is sent — within the same
// bounds as the server, so a hostile file cannot hang the tab: what it
// holds (either file version: shared/project-file.ts), or why it will not do.
function inspect(bytes: Uint8Array): ProjectFileSummary | { error: string } {
  try {
    const { manifest, pages } = readProjectArchive(bytes, { icons: false });
    return summarizeProjectFile(manifest, pages);
  } catch (error) {
    const code = error instanceof ProjectFileError ? error.code : null;
    return {
      error: code === "too_large" ? UNPACKED_TOO_LARGE : code === "too_new" ? TOO_NEW : BROKEN,
    };
  }
}

// Why the server did not import the file.
function failure(error: unknown): string {
  if (!(error instanceof ApiError)) return BROKEN;
  if (error.code === "too_large") return "Файл больше 50 МБ.";
  return error.code === "busy" || error.code === "unpacked_too_large" ? error.message : BROKEN;
}

// «Импорт проекта»: a .scribble file becomes a new project owned by the user.
export function ImportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const api = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [state, setState] = useState<State>({ step: "pick", dragging: null });

  const reset = () => setState({ step: "pick", dragging: null });
  const close = (next: boolean) => {
    if (!next) {
      abort.current?.abort();
      reset();
    }
    onOpenChange(next);
  };

  const take = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_PROJECT_FILE_BYTES) {
      setState({ step: "error", file, message: "Файл больше 50 МБ." });
      return;
    }
    setState({ step: "reading", file, loaded: 0 });
    try {
      const bytes = await readFile(file, (loaded) =>
        setState((current) =>
          current.step === "reading" && current.file === file ? { ...current, loaded } : current,
        ),
      );
      const summary = inspect(bytes);
      setState((current) => {
        if (current.step !== "reading" || current.file !== file) return current;
        return "error" in summary
          ? { step: "error", file, message: summary.error }
          : { step: "ready", file, summary, name: `${summary.name} (импорт)`.slice(0, 120) };
      });
    } catch {
      setState({ step: "error", file, message: "Не удалось прочитать файл." });
    }
  };

  const start = async (file: File, name: string) => {
    const controller = new AbortController();
    abort.current = controller;
    setState({ step: "importing", file, name, stage: "check", counts: {} });
    try {
      const last = await api.postStream<ProgressLine>(
        `/projects/import?name=${encodeURIComponent(name)}`,
        new Blob([file], { type: "application/zip" }),
        (raw) => {
          const line = raw as ProgressLine;
          if ("stage" in line) {
            setState((current) =>
              current.step === "importing"
                ? {
                    ...current,
                    stage: line.stage,
                    counts:
                      line.stage === "icons" || line.stage === "pages"
                        ? {
                            ...current.counts,
                            [line.stage]: { done: line.done, total: line.total },
                          }
                        : current.counts,
                  }
                : current,
            );
          }
        },
        controller.signal,
      );
      if (!last || !("project" in last)) {
        // A page too large to store, or a project more than the user may
        // own, is found only while importing.
        const error = last && "error" in last ? last.error : undefined;
        const message =
          error?.code === "unpacked_too_large"
            ? UNPACKED_TOO_LARGE
            : error?.code === "project_limit"
              ? localizeApiError(409, error.code, error.message, error.details)
              : BROKEN;
        setState({ step: "error", file, message });
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["projects"], exact: true });
      setState({
        step: "done",
        project: last.project,
        pages: last.pages,
        frames: last.frames,
        icons: last.icons,
        iconsReplaced: last.iconsReplaced,
      });
    } catch (error) {
      if (!controller.signal.aborted) {
        setState({ step: "error", file, message: failure(error) });
      } else {
        setState({ step: "ready", file, summary: await reread(file), name });
      }
    } finally {
      abort.current = null;
    }
  };

  // After «Остановить»: back to the checked file.
  const reread = async (file: File): Promise<ProjectFileSummary> => {
    const summary = inspect(new Uint8Array(await file.arrayBuffer()));
    return "error" in summary
      ? { name: file.name, pages: 0, frames: 0, icons: 0, missingIcons: 0 }
      : summary;
  };

  const open_ = (project: Project) => {
    useTabs.getState().open({ projectId: project.id, title: project.name });
    close(false);
    void navigate(`/projects/${project.id}`);
  };

  const onDrag = (event: DragEvent, over: boolean) => {
    if (state.step !== "pick" || !event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    const name = event.dataTransfer.items[0]?.getAsFile()?.name ?? "";
    setState({ step: "pick", dragging: over ? name : null });
  };

  const title =
    state.step === "importing"
      ? `Импортируем «${state.name}»`
      : state.step === "done"
        ? "Проект импортирован"
        : "Импорт проекта";
  const description =
    state.step === "importing"
      ? "Не закрывайте вкладку, это займёт до минуты"
      : state.step === "done"
        ? null
        : "Из файла будет создан новый проект, вы станете его владельцем";

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="gap-0 p-0 sm:max-w-[500px]">
        <DialogHeader className="gap-1 px-5 pt-5 pr-12">
          <DialogTitle className="font-semibold text-[17px]">{title}</DialogTitle>
          {description && (
            <DialogDescription className="text-[13px]">{description}</DialogDescription>
          )}
        </DialogHeader>
        <input
          ref={input}
          id={inputId}
          type="file"
          accept={`${PROJECT_FILE_EXTENSION},application/zip`}
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void take(file);
          }}
        />
        <div className="flex flex-col gap-3.5 px-5 pt-4">
          {state.step === "pick" && (
            <button
              type="button"
              onClick={() => input.current?.click()}
              onDragOver={(event) => onDrag(event, true)}
              onDragEnter={(event) => onDrag(event, true)}
              onDragLeave={(event) => onDrag(event, false)}
              onDrop={(event) => {
                event.preventDefault();
                setState({ step: "pick", dragging: null });
                void take(event.dataTransfer.files[0]);
              }}
              className={cn(
                "flex h-42 flex-col items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed text-center text-[13px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                state.dragging !== null
                  ? "border-ring bg-ring/7 text-primary"
                  : "border-input bg-muted text-muted-foreground hover:border-ring/60",
              )}
            >
              <span
                className={cn(
                  "flex size-10 items-center justify-center rounded-[10px] border bg-card [&_svg]:size-5",
                  state.dragging !== null && "border-ring",
                )}
              >
                <Icon icon={IconUpload} />
              </span>
              {state.dragging !== null ? (
                <>
                  <span className="font-semibold text-sm">Отпустите, чтобы загрузить</span>
                  {state.dragging && <span className="text-xs">{state.dragging}</span>}
                </>
              ) : (
                <>
                  <span>
                    <span className="font-medium text-foreground">Перетащите файл сюда</span> или{" "}
                    <span className="font-medium text-primary">выберите на компьютере</span>
                  </span>
                  <span className="text-xs">.scribble, до 50 МБ</span>
                </>
              )}
            </button>
          )}

          {state.step === "reading" && (
            <>
              <FileRow
                name={state.file.name}
                detail={`Загрузка · ${formatBytes(state.loaded)} из ${formatBytes(state.file.size)}`}
                action={<LinkButton onClick={reset}>Отменить</LinkButton>}
              />
              <Bar value={state.file.size ? state.loaded / state.file.size : 0} />
            </>
          )}

          {state.step === "ready" && (
            <>
              <FileRow
                name={state.file.name}
                detail={[
                  formatBytes(state.file.size),
                  plural(state.summary.pages, PAGES),
                  plural(state.summary.frames, FRAMES),
                  plural(state.summary.icons, ICONS),
                ].join(" · ")}
                action={<LinkButton onClick={() => input.current?.click()}>Заменить</LinkButton>}
              />
              {state.summary.missingIcons > 0 && (
                <Note tone="warning">
                  {plural(state.summary.missingIcons, ICONS)} не найдены в файле. Блоки останутся,
                  вместо иконок будет заглушка.
                </Note>
              )}
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={`${inputId}-name`}
                  className="font-semibold text-muted-foreground text-xs"
                >
                  Название проекта
                </label>
                <Input
                  id={`${inputId}-name`}
                  value={state.name}
                  maxLength={120}
                  onChange={(event) => setState({ ...state, name: event.target.value })}
                />
              </div>
            </>
          )}

          {state.step === "importing" && (
            <>
              <Bar value={progressOf(state.stage, state.counts)} />
              <div className="flex flex-col">
                {STAGES.map((stage) => {
                  const at = STAGES.indexOf(state.stage);
                  const index = STAGES.indexOf(stage);
                  const count =
                    stage === "icons" || stage === "pages" ? state.counts[stage] : undefined;
                  const label = {
                    check: "Проверка файла",
                    icons: "Иконки проекта",
                    pages: "Страницы",
                    styles: "Стили проекта",
                  }[stage];
                  return (
                    <StageRow
                      key={stage}
                      status={index < at ? "done" : index === at ? "active" : "waiting"}
                    >
                      {label}
                      {count && ` · ${count.done} из ${count.total}`}
                    </StageRow>
                  );
                })}
              </div>
            </>
          )}

          {state.step === "done" && (
            <div className="flex flex-col items-center gap-2 py-2 text-center">
              <Icon icon={IconCircleCheckFilled} className="size-10 text-success" />
              <span className="text-[13px]">
                «{state.project.name}» · {plural(state.pages, PAGES)} ·{" "}
                {plural(state.frames, FRAMES)} · {plural(state.icons, ICONS)}
              </span>
              {state.iconsReplaced > 0 && (
                <span className="text-muted-foreground text-xs">
                  {plural(state.iconsReplaced, ICONS)} заменены заглушками
                </span>
              )}
            </div>
          )}

          {state.step === "error" && (
            <>
              {state.file && (
                <FileRow
                  name={state.file.name}
                  detail={formatBytes(state.file.size)}
                  danger
                  action={
                    <LinkButton onClick={() => input.current?.click()}>Выбрать другой</LinkButton>
                  }
                />
              )}
              <Note tone="danger" title="Не удалось импортировать проект">
                {state.message}
              </Note>
            </>
          )}
        </div>

        <DialogFooter className="mx-0 mt-4.5 mb-0 flex-row items-center gap-2 bg-transparent px-5 py-3 sm:justify-end">
          {state.step === "importing" ? (
            <>
              <span className="flex-1 text-muted-foreground text-xs tabular-nums">
                {Math.round(progressOf(state.stage, state.counts) * 100)}%
              </span>
              <Button variant="outline" onClick={() => abort.current?.abort()}>
                Остановить
              </Button>
            </>
          ) : state.step === "done" ? (
            <>
              <Button variant="outline" onClick={() => close(false)}>
                Закрыть
              </Button>
              <Button onClick={() => open_(state.project)}>Открыть проект</Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => close(false)}>
                Отмена
              </Button>
              {state.step === "error" ? (
                <Button
                  onClick={() => (state.file ? void take(state.file) : input.current?.click())}
                >
                  Повторить
                </Button>
              ) : (
                <Button
                  disabled={state.step !== "ready" || state.name.trim() === ""}
                  onClick={() =>
                    state.step === "ready" && void start(state.file, state.name.trim())
                  }
                >
                  Импортировать
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Overall progress: checking 5%, icons and pages 45% each by count, styles 5%.
function progressOf(
  stage: Stage,
  counts: Partial<Record<"icons" | "pages", { done: number; total: number }>>,
): number {
  const part = (key: "icons" | "pages") => {
    const count = counts[key];
    return count && count.total > 0 ? count.done / count.total : 0;
  };
  switch (stage) {
    case "check":
      return 0.03;
    case "icons":
      return 0.05 + 0.45 * part("icons");
    case "pages":
      return 0.5 + 0.45 * part("pages");
    case "styles":
      return 0.97;
  }
}

function FileRow({
  name,
  detail,
  action,
  danger,
}: {
  name: string;
  detail: string;
  action?: ReactNode;
  danger?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-[10px] border bg-card px-3 py-2.5",
        danger && "border-destructive/40",
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary [&_svg]:size-3.75">
        <Icon icon={IconFileZip} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-medium font-mono text-[13px]">{name}</span>
        <span className="truncate text-muted-foreground text-xs">{detail}</span>
      </span>
      {action}
    </div>
  );
}

function LinkButton({ onClick, children }: { onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 rounded-sm font-medium text-primary text-xs outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {children}
    </button>
  );
}

function Bar({ value }: { value: number }) {
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      className="h-1.5 overflow-hidden rounded-full bg-muted"
    >
      <div
        className="h-full rounded-full bg-primary transition-[width]"
        style={{ width: `${Math.max(2, Math.min(100, value * 100))}%` }}
      />
    </div>
  );
}

function Note({
  tone,
  title,
  children,
}: {
  tone: "warning" | "danger";
  title?: string;
  children: ReactNode;
}) {
  return (
    <div
      role={tone === "danger" ? "alert" : undefined}
      className={cn(
        "flex gap-2.5 rounded-[10px] px-3 py-2.5 leading-[1.45]",
        tone === "warning"
          ? "bg-warning/10 text-[12.5px]"
          : "bg-destructive/9 text-[13px] text-destructive",
      )}
    >
      <Icon
        icon={tone === "warning" ? IconAlertTriangle : IconAlertCircle}
        className={cn("mt-0.5 size-4 shrink-0", tone === "warning" && "text-warning")}
      />
      <span className="flex flex-col gap-0.5">
        {title && <span className="font-semibold">{title}</span>}
        <span className={cn(tone === "danger" && "text-foreground")}>{children}</span>
      </span>
    </div>
  );
}

function StageRow({
  status,
  children,
}: {
  status: "done" | "active" | "waiting";
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex h-6.5 items-center gap-2.5 text-[13px]",
        status === "waiting" && "text-muted-foreground",
        status === "active" && "font-medium",
      )}
    >
      {status === "done" ? (
        <span className="flex size-4 items-center justify-center rounded-full bg-success text-white">
          <Icon icon={IconCheck} className="size-2.75" stroke={3} />
        </span>
      ) : status === "active" ? (
        <span className="size-4 animate-spin rounded-full border-2 border-primary border-r-transparent" />
      ) : (
        <span className="size-4 rounded-full border-[1.5px] border-input" />
      )}
      {children}
    </div>
  );
}
