import {
  IconAlertTriangle,
  IconCheck,
  IconDownload,
  IconFileCode,
  IconInfoCircle,
  IconUpload,
  IconX,
} from "@tabler/icons-react";
import { cn } from "cn";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useActivePage } from "@/canvas/active-page";
import { DEFAULT_STYLE, type NodeStyle } from "@/canvas/style";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { toastError } from "@/lib/notify";
import { formatBytes } from "@/project/ExportDialog";
import { CodeEditor } from "./CodeEditor";
import { DiagramPreview } from "./DiagramPreview";
import { type DiagramFormat, FORMAT_NAMES, formatOfFile } from "./detect";
import { type DrawioFile, parseDrawio } from "./drawio";
import { onPageUnavailable, useDiagramInsert } from "./insert";
import { parseMermaid } from "./mermaid";
import { type Diagram, type Direction, diagramSummary, plural } from "./model";
import { parsePlantUml } from "./plantuml";
import { diagramToNodes, shapeNames } from "./to-nodes";

// New blocks from a diagram: white with a graphite border, 1.5px lines.
export const DIAGRAM_STYLE: NodeStyle = {
  ...DEFAULT_STYLE,
  fillStyle: "solid",
  fillColor: "paper",
  strokeColor: "#57504b",
  strokeWidth: 1.5,
};

const PLACEHOLDERS = {
  mermaid: "flowchart LR\n  api[API] --> db[(Postgres)]\n  api -.-> cache[(Redis)]",
  plantuml: '@startuml\nnode "API" as api\ndatabase "Postgres" as db\napi -> db : SQL\n@enduml',
};

type TextFormat = "mermaid" | "plantuml";

function Segmented<T extends string>({
  value,
  items,
  onChange,
  className,
}: {
  value: T;
  // `disabled`: why the item cannot be picked now (shown on hover).
  items: { value: NoInfer<T>; label: ReactNode; disabled?: string | null }[];
  onChange(value: NoInfer<T>): void;
  className?: string;
}) {
  return (
    <div className={cn("flex h-8 gap-0.5 rounded-lg bg-muted p-0.5 text-[12.5px]", className)}>
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          aria-pressed={value === item.value}
          disabled={!!item.disabled}
          title={item.disabled ?? undefined}
          onClick={() => onChange(item.value)}
          className={cn(
            "flex flex-[1_0_auto] items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50",
            value === item.value
              ? "bg-card font-medium text-foreground shadow-control"
              : "text-muted-foreground enabled:hover:text-foreground",
          )}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

function Label({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex h-5 items-center justify-between">
      <span className="font-semibold text-[11px] text-muted-foreground">{children}</span>
      {aside}
    </div>
  );
}

function StatusDot({ tone }: { tone: "ok" | "error" | "idle" }) {
  return (
    <span
      className={cn(
        "size-1.75 shrink-0 rounded-full",
        tone === "ok"
          ? "bg-success"
          : tone === "error"
            ? "bg-destructive"
            : "bg-muted-foreground/50",
      )}
    />
  );
}

// «Импорт диаграммы» (the project menu, a pasted diagram): Mermaid and
// PlantUML code laid out as blocks and lines, or a draw.io file's pages kept
// as drawn; into a new frame on the open page or onto new pages.
export function DiagramImportDialog({
  projectId,
  open,
  onOpenChange,
  initial,
}: {
  projectId: string;
  open: boolean;
  onOpenChange(open: boolean): void;
  // Opened with code already (a paste).
  initial?: { format: DiagramFormat; text: string } | null;
}) {
  const [tab, setTab] = useState<DiagramFormat>("mermaid");
  const [code, setCode] = useState<Record<TextFormat, string>>({ mermaid: "", plantuml: "" });
  const [target, setTarget] = useState<"frame" | "page">("frame");
  const [direction, setDirection] = useState<Direction | null>(null);
  const [colors, setColors] = useState<"source" | "palette">("source");
  const [file, setFile] = useState<{ name: string; size: number; parsed: DrawioFile } | null>(null);
  const [pickedPages, setPickedPages] = useState<Set<number>>(new Set());
  const [drawioTarget, setDrawioTarget] = useState<"pages" | "current">("pages");
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const insert = useDiagramInsert(projectId);
  // The last version without errors, per text format (the preview shows it).
  const lastGood = useRef<Record<TextFormat, Diagram | null>>({ mermaid: null, plantuml: null });

  // On opening with code (a paste): put it in its tab.
  const acceptRef = useRef<(name: string, size: number, text: string) => void>(() => {});
  useEffect(() => {
    if (!open) return;
    setBusy(false);
    if (initial) {
      if (initial.format === "drawio") {
        acceptRef.current("Из буфера", initial.text.length, initial.text);
        setTab("drawio");
      } else {
        setCode((c) => ({ ...c, [initial.format]: initial.text }));
        setTab(initial.format);
      }
    }
  }, [open, initial]);

  const textFormat: TextFormat | null = tab === "drawio" ? null : tab;
  const parsed = useMemo(() => {
    if (!textFormat) return null;
    const text = code[textFormat];
    if (!text.trim()) return null;
    return textFormat === "mermaid" ? parseMermaid(text) : parsePlantUml(text);
  }, [textFormat, code]);
  if (textFormat && parsed && parsed.errors.length === 0 && parsed.nodes.length > 0) {
    lastGood.current[textFormat] = parsed;
  }
  if (textFormat && !code[textFormat].trim()) lastGood.current[textFormat] = null;
  const shown = textFormat ? lastGood.current[textFormat] : null;
  const errors = parsed?.errors ?? [];
  const dir = direction ?? shown?.direction ?? "TB";
  const preview = useMemo(
    () =>
      shown
        ? diagramToNodes(shown, { direction: dir, colors, style: DIAGRAM_STYLE, frame: null })
        : null,
    [shown, dir, colors],
  );

  acceptRef.current = acceptDrawio;
  function acceptDrawio(name: string, size: number, text: string) {
    const result = parseDrawio(text);
    if ("error" in result) {
      toast.error(result.error);
      return;
    }
    setFile({ name, size, parsed: result });
    setPickedPages(new Set(result.pages.map((_, i) => i)));
  }

  const readFile = async (picked: File) => {
    const format = formatOfFile(picked.name);
    if (!format) {
      toast.error("Нужен файл .mmd, .puml или .drawio");
      return;
    }
    const text = await picked.text();
    if (format === "drawio") {
      acceptDrawio(picked.name, picked.size, text);
    } else {
      setCode((c) => ({ ...c, [format]: text }));
    }
    setTab(format);
  };

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (textFormat) setCode((c) => ({ ...c, [textFormat]: text }));
    } catch {
      toast.error("Браузер не дал прочитать буфер — вставьте код вручную (⌘V)");
    }
  };

  const drawioPages = file ? file.parsed.pages.filter((_, i) => pickedPages.has(i)) : [];
  // The open page may take no edits now (no connection, read-only).
  const pageEditor = useActivePage((page) => page.editor);
  const pageAccess = useActivePage((page) => page.access);
  const pageUnavailable = onPageUnavailable({ editor: pageEditor, access: pageAccess });
  const onThisPage = tab === "drawio" ? drawioTarget === "current" : target === "frame";
  const canImport =
    !busy &&
    !(onThisPage && pageUnavailable) &&
    (tab === "drawio"
      ? drawioPages.length > 0
      : !!shown && errors.length === 0 && !!parsed && parsed.nodes.length > 0);

  const run = async () => {
    setBusy(true);
    try {
      if (tab === "drawio") {
        const { ids: icons, skipped } = await insert.uploadImages(
          drawioPages.map((p) => p.diagram),
        );
        if (skipped > 0) {
          toast.warning(
            `${plural(skipped, "картинку", "картинки", "картинок")} не удалось перенести — блоки остались без них`,
          );
        }
        const opened: string[] = [];
        for (const page of drawioPages) {
          const converted = diagramToNodes(page.diagram, {
            direction: "TB",
            colors,
            style: DIAGRAM_STYLE,
            frame: drawioTarget === "current" ? page.name : null,
            icons,
          });
          if (drawioTarget === "current") insert.onPage(converted);
          else opened.push(await insert.newPage(page.name, converted));
        }
        if (opened[0]) insert.openPage(opened[0]);
      } else if (shown && textFormat) {
        const name = FORMAT_NAMES[textFormat];
        const converted = diagramToNodes(shown, {
          direction: dir,
          colors,
          style: DIAGRAM_STYLE,
          frame: target === "frame" ? name : null,
        });
        if (target === "frame") insert.onPage(converted);
        else insert.openPage(await insert.newPage(`Диаграмма ${name}`, converted));
      }
      toast.success("Диаграмма импортирована");
      onOpenChange(false);
    } catch (error) {
      toastError(error, "Не удалось импортировать диаграмму");
    } finally {
      setBusy(false);
    }
  };

  const status = (() => {
    if (tab === "drawio") {
      if (!file) return { tone: "idle" as const, text: "Выберите файл .drawio" };
      if (onThisPage && pageUnavailable) return { tone: "error" as const, text: pageUnavailable };
      const n = drawioPages.length;
      return {
        tone: n > 0 ? ("ok" as const) : ("idle" as const),
        text:
          drawioTarget === "pages" ? (
            <>
              Будет создано:{" "}
              <span className="text-foreground">
                {plural(n, "страница", "страницы", "страниц")}
              </span>
            </>
          ) : (
            <>
              На эту страницу:{" "}
              <span className="text-foreground">{plural(n, "фрейм", "фрейма", "фреймов")}</span>
            </>
          ),
      };
    }
    if (errors.length > 0)
      return { tone: "error" as const, text: "Исправьте ошибку, чтобы импортировать" };
    if (!parsed || parsed.nodes.length === 0)
      return { tone: "idle" as const, text: "Вставьте код диаграммы" };
    if (onThisPage && pageUnavailable) return { tone: "error" as const, text: pageUnavailable };
    return {
      tone: "ok" as const,
      text: (
        <>
          Распознано: <span className="text-foreground">{diagramSummary(parsed)}</span>
          {` · фигуры: ${shapeNames(parsed).join(", ")}`}
        </>
      ),
    };
  })();

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[min(820px,calc(100vh-32px))] w-[960px] max-w-[calc(100vw-32px)] flex-col gap-0 p-0 text-[13px] sm:max-w-[960px]"
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes("Files")) {
            event.preventDefault();
            setDragOver(true);
          }
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(event) => {
          const picked = event.dataTransfer.files[0];
          setDragOver(false);
          if (picked) {
            event.preventDefault();
            void readFile(picked);
          }
        }}
      >
        <div className="flex items-center gap-4 pt-4 pr-4 pl-5">
          <DialogTitle className="flex-1 font-semibold text-[17px]">Импорт диаграммы</DialogTitle>
          <Segmented
            className="w-75"
            value={tab}
            onChange={setTab}
            items={(["mermaid", "plantuml", "drawio"] as const).map((f) => ({
              value: f,
              label: FORMAT_NAMES[f],
            }))}
          />
          <button
            type="button"
            aria-label="Закрыть"
            onClick={() => onOpenChange(false)}
            className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Icon icon={IconX} className="size-4" />
          </button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".mmd,.mermaid,.puml,.plantuml,.drawio,.xml"
          className="hidden"
          onChange={(event) => {
            const picked = event.target.files?.[0];
            if (picked) void readFile(picked);
            event.target.value = "";
          }}
        />
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-4">
          {textFormat ? (
            <>
              <div className="flex gap-4">
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Label
                    aside={
                      errors.length > 0 ? (
                        <span className="flex items-center gap-1 font-medium text-[11.5px] text-destructive">
                          <Icon icon={IconAlertTriangle} className="size-3.5" />
                          {plural(errors.length, "ошибка", "ошибки", "ошибок")}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void pasteFromClipboard()}
                          className="font-medium text-[11.5px] text-primary hover:underline"
                        >
                          Вставить из буфера
                        </button>
                      )
                    }
                  >
                    Код
                  </Label>
                  <div className="flex h-85 flex-col">
                    <div className="relative flex min-h-0 flex-1">
                      <CodeEditor
                        value={code[textFormat]}
                        onChange={(text) => setCode((c) => ({ ...c, [textFormat]: text }))}
                        format={textFormat}
                        errorLines={new Set(errors.map((e) => e.line))}
                      />
                      {!code[textFormat] && (
                        <pre className="pointer-events-none absolute top-2.5 left-12 font-mono text-[12.5px] text-muted-foreground/70 leading-[22px]">
                          {PLACEHOLDERS[textFormat]}
                        </pre>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => fileInput.current?.click()}
                      className={cn(
                        "mt-2 flex h-11 shrink-0 items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-input border-dashed text-[12.5px] text-muted-foreground hover:border-ring/60",
                        dragOver && "border-ring bg-ring/6 text-foreground",
                      )}
                    >
                      <Icon icon={IconUpload} className="size-4" />
                      Или перетащите файл <span className="font-mono">.mmd</span>,{" "}
                      <span className="font-mono">.puml</span>,{" "}
                      <span className="font-mono">.drawio</span>
                    </button>
                  </div>
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Label
                    aside={
                      <span className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                        <StatusDot tone={errors.length > 0 ? "error" : shown ? "ok" : "idle"} />
                        Обновляется при вводе
                      </span>
                    }
                  >
                    Предпросмотр
                  </Label>
                  <div className="relative flex h-[calc(340px+52px)] overflow-hidden rounded-[10px] border bg-document bg-[radial-gradient(color-mix(in_oklab,var(--document-foreground)_12%,transparent)_1px,transparent_1px)] bg-size-[16px_16px]">
                    {preview ? (
                      <div className="m-4 flex flex-1 border border-[#ddd8d5] bg-white p-3">
                        <DiagramPreview items={preview.nodes} />
                      </div>
                    ) : (
                      <p className="m-auto max-w-56 text-center text-document-muted-foreground text-xs">
                        Здесь появится схема — вставьте код слева или перетащите файл
                      </p>
                    )}
                    {errors[0] && (
                      <div className="absolute inset-x-3 bottom-3 flex gap-2 rounded-lg border border-destructive/30 bg-card px-3 py-2 shadow-control">
                        <Icon
                          icon={IconAlertTriangle}
                          className="mt-px size-4 shrink-0 text-destructive"
                        />
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <span className="font-medium">{errors[0].message}</span>
                          <span className="text-muted-foreground text-xs">
                            {errors[0].hint ? `${errors[0].hint} ` : ""}
                            {shown ? "Показана последняя версия без ошибок." : ""}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-[1.3fr_1fr_1fr] gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label>Куда вставить</Label>
                  <Segmented
                    value={target}
                    onChange={setTarget}
                    items={[
                      {
                        value: "frame",
                        label: "Новый фрейм на этой странице",
                        disabled: pageUnavailable,
                      },
                      { value: "page", label: "Новая страница" },
                    ]}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Направление</Label>
                  <Segmented
                    value={dir}
                    onChange={setDirection}
                    items={[
                      { value: "TB", label: "Сверху вниз" },
                      { value: "LR", label: "Слева направо" },
                    ]}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Цвета</Label>
                  <Segmented
                    value={colors}
                    onChange={setColors}
                    items={[
                      { value: "source", label: "Из кода" },
                      { value: "palette", label: "Палитра схем" },
                    ]}
                  />
                </div>
              </div>
            </>
          ) : (
            <DrawioPanel
              file={file}
              picked={pickedPages}
              onPick={setPickedPages}
              target={drawioTarget}
              onTarget={setDrawioTarget}
              pageUnavailable={pageUnavailable}
              colors={colors}
              onColors={setColors}
              dragOver={dragOver}
              onChoose={() => fileInput.current?.click()}
            />
          )}
        </div>
        <div className="mt-4 flex items-center gap-2 border-t px-5 py-3">
          <div className="flex min-w-0 flex-1 items-center gap-2 text-[12.5px] text-muted-foreground">
            <StatusDot tone={status.tone} />
            <span className="truncate">{status.text}</span>
          </div>
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button disabled={!canImport} onClick={() => void run()}>
            {busy ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Icon icon={IconDownload} data-icon="inline-start" />
            )}
            Импортировать
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SummaryRow({ ok, title, text }: { ok: boolean; title: string; text: string }) {
  return (
    <div className="flex gap-2.5 py-1.5">
      <Icon
        icon={ok ? IconCheck : IconInfoCircle}
        className={cn("mt-0.5 size-4 shrink-0", ok ? "text-success" : "text-warning")}
      />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium">{title}</span>
        <span className="text-muted-foreground text-xs">{text}</span>
      </div>
    </div>
  );
}

function DrawioPanel({
  file,
  picked,
  onPick,
  target,
  onTarget,
  pageUnavailable,
  colors,
  onColors,
  dragOver,
  onChoose,
}: {
  file: { name: string; size: number; parsed: DrawioFile } | null;
  picked: ReadonlySet<number>;
  onPick(pages: Set<number>): void;
  target: "pages" | "current";
  onTarget(target: "pages" | "current"): void;
  // Why the open page cannot take the diagrams now (null: it can).
  pageUnavailable: string | null;
  colors: "source" | "palette";
  onColors(colors: "source" | "palette"): void;
  dragOver: boolean;
  onChoose(): void;
}) {
  if (!file) {
    return (
      <button
        type="button"
        onClick={onChoose}
        className={cn(
          "flex h-72 w-full flex-col items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-input border-dashed text-muted-foreground hover:border-ring/60",
          dragOver && "border-ring bg-ring/6 text-foreground",
        )}
      >
        <Icon icon={IconUpload} className="size-5" />
        <span className="text-[13px]">
          Перетащите файл <span className="font-mono">.drawio</span> или выберите его
        </span>
        <span className="text-xs">Страницы, фигуры, связи, контейнеры и встроенные картинки</span>
      </button>
    );
  }
  const pages = file.parsed.pages;
  const shapes = pages.reduce((s, p) => s + p.diagram.nodes.length, 0);
  const links = pages.reduce((s, p) => s + p.diagram.edges.length, 0);
  const chosen = pages.filter((_, i) => picked.has(i));
  const total = chosen.reduce((s, p) => s + p.diagram.nodes.length, 0);
  const unknown = chosen.flatMap((p) => p.unknown);
  // The unknown ones by kind, most common first: «нарисованная» for shapes
  // drawn inline in the file (stencils), else the draw.io shape name.
  const unknownKinds = [
    ...unknown
      .reduce((m, u) => {
        const kind = u.shape.startsWith("stencil(")
          ? "нарисованные в файле"
          : u.shape.replace(/^mxgraph\./, "") || "без формы";
        return m.set(kind, (m.get(kind) ?? 0) + 1);
      }, new Map<string, number>())
      .entries(),
  ].sort((a, b) => b[1] - a[1]);
  const containers = chosen.reduce((s, p) => s + p.diagram.boxes.length, 0);
  const images = chosen.reduce((s, p) => s + p.images, 0);
  const chosenLinks = chosen.reduce((s, p) => s + p.diagram.edges.length, 0);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3 rounded-[10px] border bg-card px-3 py-2.5">
        <div className="flex size-9 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Icon icon={IconFileCode} className="size-4.5" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{file.name}</span>
          <span className="text-muted-foreground text-xs">
            {formatBytes(file.size)} · {plural(pages.length, "страница", "страницы", "страниц")} ·{" "}
            {plural(shapes, "фигура", "фигуры", "фигур")} ·{" "}
            {plural(links, "связь", "связи", "связей")}
          </span>
        </div>
        <button
          type="button"
          onClick={onChoose}
          className="font-medium text-[12.5px] text-primary hover:underline"
        >
          Заменить
        </button>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label
              aside={
                <button
                  type="button"
                  onClick={() => onPick(new Set(pages.map((_, i) => i)))}
                  className="font-medium text-[11.5px] text-primary hover:underline"
                >
                  Выбрать все
                </button>
              }
            >
              Страницы файла · выбрано {picked.size} из {pages.length}
            </Label>
            <div className="flex flex-col rounded-[10px] border">
              {pages.map((page, i) => (
                // biome-ignore lint/a11y/noLabelWithoutControl: the checkbox is inside
                <label
                  // biome-ignore lint/suspicious/noArrayIndexKey: pages in file order
                  key={i}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 px-3 py-2.5",
                    i > 0 && "border-t",
                  )}
                >
                  <Checkbox
                    checked={picked.has(i)}
                    onCheckedChange={(on) => {
                      const next = new Set(picked);
                      if (on) next.add(i);
                      else next.delete(i);
                      onPick(next);
                    }}
                  />
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">{page.name}</span>
                    <span className="text-muted-foreground text-xs">
                      {plural(page.diagram.nodes.length, "фигура", "фигуры", "фигур")} ·{" "}
                      {plural(page.diagram.edges.length, "связь", "связи", "связей")}
                    </span>
                  </div>
                </label>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Куда вставить</Label>
            <Segmented
              value={target}
              onChange={onTarget}
              items={[
                { value: "pages", label: "Каждую в новую страницу" },
                { value: "current", label: "Всё в текущую", disabled: pageUnavailable },
              ]}
            />
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label>Как перенесётся</Label>
            <div className="flex flex-col rounded-[10px] border px-3 py-1.5">
              <SummaryRow
                ok
                title={`Фигуры · ${total}`}
                text={
                  unknown.length > 0
                    ? `Перенесутся все; ${total - unknown.length} — в похожие формы scribble (БД, серверы, ромбы, облака…)`
                    : "Перенесутся все — в похожие формы scribble (БД, серверы, ромбы, облака…)"
                }
              />
              {unknown.length > 0 && (
                <SummaryRow
                  ok={false}
                  title={`${plural(unknown.length, "фигура", "фигуры", "фигур")} → прямоугольник`}
                  text={`Похожей формы в scribble нет — останутся прямоугольниками с тем же текстом, цветом и размером: ${unknownKinds
                    .slice(0, 3)
                    .map(([kind, n]) => `${kind} · ${n}`)
                    .join(", ")}${unknownKinds.length > 3 ? "…" : ""}`}
                />
              )}
              <SummaryRow
                ok
                title={`Связи · ${chosenLinks}`}
                text="Линии сохранят изгибы, подписи и стрелки"
              />
              {containers > 0 && (
                <SummaryRow
                  ok
                  title={`Контейнеры · ${containers}`}
                  text="Станут группами, вложенность сохранится"
                />
              )}
              {images > 0 && (
                <SummaryRow
                  ok
                  title={`Картинки · ${images}`}
                  text="Встроенные картинки добавятся в иконки проекта"
                />
              )}
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Цвета</Label>
            <Segmented
              value={colors}
              onChange={onColors}
              items={[
                { value: "source", label: "Оставить исходные" },
                { value: "palette", label: "Подобрать из палитры схем" },
              ]}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
