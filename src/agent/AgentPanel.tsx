import { conversationTitle } from "@shared/agent-history";
import type { AgentAttachment } from "@shared/schemas";
import { isImageAttachment, MAX_AGENT_ATTACHMENTS } from "@shared/schemas";
import {
  IconArrowLeft,
  IconArrowUp,
  IconGripVertical,
  IconHistory,
  IconMinus,
  IconPaperclip,
  IconPlayerStopFilled,
  IconPlus,
  IconRotate,
  IconSparkles,
} from "@tabler/icons-react";
import { cn } from "cn";
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useApi } from "@/api/ApiProvider";
import { useAgentStatus } from "@/api/queries";
import { useActivePage } from "@/canvas/active-page";
import { observeNodes, readNodes, type StyledNode } from "@/canvas/doc";
import { layerName } from "@/canvas/layers";
import { colorToCss } from "@/canvas/style";
import { useMe } from "@/collab/usePresence";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useOutline } from "@/project/outline-store";
import { projectPath } from "@/tabs/model";
import { AttachmentChip, imageUrl, MentionButton } from "./AgentAttach";
import { HistoryView, when } from "./AgentHistory";
import { agentWork, partialEdits } from "./activity";
import {
  type AgentMessage,
  currentPageSchema,
  reapplyBlocked,
  STALE_EDITS,
  useAgent,
} from "./agent-store";
import { type Inline, parseAnswer, parseInline } from "./answer";
import { ATTACH_ACCEPT, readAttachment } from "./attachments";
import type { AgentEdit } from "./edits";
import { modelName } from "./model-name";
import { AskCard, LockNote, ResultCard, WorkSteps } from "./Proposal";
import { useAgentBackground } from "./useAgentBackground";
import { clampWindow, useWindowBox, WINDOW_BOTTOM } from "./window-box";
import { parseWork } from "./work";

const EMPTY: readonly AgentMessage[] = [];

// «image.png», «image 2.png»…
function uniqueName(name: string, taken: readonly { name: string }[]): string {
  const names = new Set(taken.map((file) => file.name));
  if (!names.has(name)) return name;
  const dot = name.lastIndexOf(".");
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  let n = 2;
  while (names.has(`${base} ${n}${ext}`)) n++;
  return `${base} ${n}${ext}`;
}
const NO_EDITS: AgentEdit[] = [];

// The page's nodes by id (labels and colours for element chips), kept in
// step with the document.
function useNodeIndex(): Map<string, StyledNode> {
  const doc = useActivePage((state) => state.doc);
  const [version, setVersion] = useState(0);
  useEffect(() => (doc ? observeNodes(doc, () => setVersion((v) => v + 1)) : undefined), [doc]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` marks document changes
  return useMemo(
    () => new Map(doc ? readNodes(doc).map((node) => [node.id, node]) : []),
    [doc, version],
  );
}

function chipColor(node: StyledNode): string {
  const { fillStyle, fillColor, strokeColor, strokeStyle } = node.style;
  const colour = fillStyle !== "none" && fillColor !== "paper" ? fillColor : strokeColor;
  return strokeStyle === "none" && fillStyle === "none"
    ? "var(--muted-foreground)"
    : colorToCss(colour, false);
}

// The agent sees ids shortened to their start (server/agent/page-text.ts).
function findNode(nodes: Map<string, StyledNode>, id: string): StyledNode | undefined {
  const exact = nodes.get(id);
  if (exact || id.length < 6) return exact;
  const found = [...nodes.values()].filter((node) => node.id.startsWith(id));
  return found.length === 1 ? found[0] : undefined;
}

// A line reads as what it connects ("Nginx → Airflow"); anything else by its name.
function chipName(node: StyledNode, nodes: Map<string, StyledNode>): string {
  if (node.type !== "line") return layerName(node);
  const end = (id: string | undefined) => {
    const other = id ? nodes.get(id) : undefined;
    return other ? layerName(other) : "точка";
  };
  return `${end(node.startBinding?.nodeId)} → ${end(node.endBinding?.nodeId)}`;
}

// An element the agent named: a chip with its colour and name; a click
// selects it on the canvas and brings it into view.
function ElementChip({ id, nodes }: { id: string; nodes: Map<string, StyledNode> }) {
  const editor = useActivePage((state) => state.editor);
  const node = findNode(nodes, id);
  if (!node) {
    return <span className="text-muted-foreground line-through">элемент удалён</span>;
  }
  return (
    <button
      type="button"
      onClick={() => editor?.selectIds([node.id])}
      title={
        node.text.trim() && node.text.trim() !== chipName(node, nodes)
          ? `${chipName(node, nodes)} · ${node.text.trim()}`
          : chipName(node, nodes)
      }
      className="mx-0.5 inline-flex h-5 max-w-45 items-center gap-1 rounded-[5px] border bg-card px-1.5 align-middle font-medium text-xs hover:border-ring"
    >
      <span className="size-[7px] shrink-0 rounded-[2px]" style={{ background: chipColor(node) }} />
      <span className="truncate">{chipName(node, nodes)}</span>
    </button>
  );
}

function Inlines({ inlines, nodes }: { inlines: Inline[]; nodes: Map<string, StyledNode> }) {
  return inlines.map((inline, index) => {
    const key = `${index}`;
    switch (inline.kind) {
      case "bold":
        return (
          <strong key={key} className="font-semibold">
            {inline.text}
          </strong>
        );
      case "code":
        return (
          <code key={key} className="rounded bg-muted px-1 font-mono text-[12px]">
            {inline.text}
          </code>
        );
      case "ref":
        return <ElementChip key={key} id={inline.id} nodes={nodes} />;
      default:
        return <span key={key}>{inline.text}</span>;
    }
  });
}

function Answer({
  message,
  nodes,
  last,
  onStep,
  pageId,
  canEdit,
}: {
  message: AgentMessage;
  nodes: Map<string, StyledNode>;
  last: boolean;
  onStep(text: string): void;
  pageId: string;
  canEdit: boolean;
}) {
  // The plan, edits and question are not for reading as text: the steps,
  // result and question cards show them.
  const work = useMemo(() => parseWork(message.text), [message.text]);
  const { blocks, suggestions } = useMemo(() => parseAnswer(work.text), [work.text]);
  const stop = useAgent((state) => state.stop);
  const streaming = message.streaming === true;
  const asking = last && !streaming && work.ask !== null;
  const working = streaming && (work.plan.length > 0 || work.blocks.length > 0 || work.open);
  const drafted = useMemo(
    () => (streaming ? partialEdits(message.text) : (message.proposal?.edits ?? NO_EDITS)),
    [streaming, message.text, message.proposal],
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5 font-semibold text-primary text-xs">
        <Icon icon={IconSparkles} className="size-3.5" />
        Агент
      </div>
      {message.streaming && !message.text && (
        <div className="flex gap-1 py-1" role="status" aria-label="Агент думает">
          {[0, 1, 2].map((dot) => (
            <span
              key={dot}
              className="size-1.5 animate-pulse rounded-full bg-muted-foreground/60"
              style={{ animationDelay: `${dot * 160}ms` }}
            />
          ))}
        </div>
      )}
      {blocks.map((block, index) =>
        block.kind === "p" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: blocks only grow at the end
          <p key={index} className="whitespace-pre-line text-[13px] leading-normal">
            <Inlines inlines={block.inlines} nodes={nodes} />
          </p>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: blocks only grow at the end
          <List key={index} ordered={block.kind === "ol"} start={block.start}>
            {block.items.map((item, at) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: items only grow at the end
              <li key={at}>
                <Inlines inlines={item} nodes={nodes} />
              </li>
            ))}
          </List>
        ),
      )}
      {(streaming || asking) && <WorkSteps work={work} streaming={streaming} />}
      {working && work.plan.length === 0 && (
        <div className="flex items-center gap-2 text-[12.5px] text-muted-foreground" role="status">
          <span className="size-1.5 animate-pulse rounded-full bg-success" />
          Готовлю правки…
        </div>
      )}
      {(working || asking) && canEdit && (
        <LockNote
          nodes={nodes}
          edits={drafted}
          until={asking ? "пока агент ждёт ответа" : "пока я работаю"}
        />
      )}
      {working && (
        <div>
          <Button variant="outline" onClick={() => stop(pageId)}>
            Остановить
          </Button>
        </div>
      )}
      {work.ask && (
        <AskCard
          ask={work.ask}
          active={asking}
          applied={(message.proposal?.edits.length ?? 0) > 0}
          onPick={onStep}
        />
      )}
      {message.proposal && !streaming && (
        <ResultCard message={message} nodes={nodes} pageId={pageId} canEdit={canEdit} />
      )}
      {message.error && (
        <div className="rounded-lg bg-destructive/10 px-2.5 py-2 text-[12.5px] text-destructive leading-snug">
          {message.error}
        </div>
      )}
      {!streaming && last && !work.ask && suggestions.length > 0 && (
        <div className="mt-0.5 flex flex-wrap gap-1.5">
          {suggestions.map((step) => (
            <Button
              key={step}
              variant="outline"
              className="h-7 rounded-[7px] px-2.5 text-[12.5px]"
              onClick={() => onStep(step)}
            >
              {step}
            </Button>
          ))}
        </div>
      )}
      {!streaming && !message.error && !message.proposal && !work.ask && work.plan.length === 0 && (
        <span className="text-[11.5px] text-muted-foreground">Только анализ, схему не менял.</span>
      )}
    </div>
  );
}

function List({
  ordered,
  start,
  children,
}: {
  ordered: boolean;
  start?: number;
  children: ReactNode;
}) {
  const className = cn(
    "m-0 flex flex-col gap-2 pl-[18px] text-[13px] leading-normal",
    ordered ? "list-decimal" : "list-disc",
  );
  return ordered ? (
    <ol className={className} start={start}>
      {children}
    </ol>
  ) : (
    <ul className={className}>{children}</ul>
  );
}

// Talks with the agent about the open page: it sees the page and the
// selection, advises and proposes edits (previewed on the canvas, applied by
// an editor).
export function AgentPanel({
  projectId,
  pageId,
  pageName,
  canEdit,
  onCollapse,
}: {
  projectId: string;
  pageId: string;
  pageName: string;
  canEdit: boolean;
  onCollapse(): void;
}) {
  const api = useApi();
  const messages = useAgent((state) => state.conversations[pageId] ?? EMPTY);
  const ask = useAgent((state) => state.ask);
  const stop = useAgent((state) => state.stop);
  const reset = useAgent((state) => state.reset);
  const selectedIds = useActivePage((state) => state.selectedIds);
  const nodes = useNodeIndex();
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<AgentAttachment[]>([]);
  const [dropping, setDropping] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const busy = messages.at(-1)?.streaming === true;
  const [view, setView] = useState<"chat" | "history">("chat");
  // The one selected element's name (for the suggestions and the scope chip).
  const soleSelected = selectedIds.length === 1 ? nodes.get(selectedIds[0] as string) : undefined;
  const selectedName = soleSelected ? chipName(soleSelected, nodes) : null;
  // While it works: the frames it changes.
  const working = messages.at(-1)?.streaming ? (messages.at(-1)?.text ?? "") : "";
  // Measured again when an edit arrives, not on every streamed word.
  const workEdits = working ? JSON.stringify(partialEdits(working)) : "";
  const workPlace = useMemo(
    () =>
      workEdits ? agentWork([...nodes.values()], JSON.parse(workEdits) as AgentEdit[]).place : "",
    [workEdits, nodes],
  );
  const me = useMe();
  const background = useAgentBackground();
  const navigate = useNavigate();
  const open = useAgent((state) => state.open);
  const reapply = useAgent((state) => state.reapply);
  const first = messages.find((message) => message.role === "user");
  // The conversation's name (the agent gives it in its first answer).
  const title =
    view === "history" ? "История диалогов" : conversationTitle(messages) || "Новый диалог";
  const model = modelName(useAgentStatus().data?.model);
  // The conversation is the project's: everyone in it sees what is asked
  // here (and with which model) — said on the subtitle's hover.
  const sharedNote = `Диалог виден всем участникам проекта${model ? ` · ${model}` : ""}`;
  // A conversation opened from history (someone else's, or before a reload).
  const past = messages.length > 0 && messages.every((message) => message.restored);
  const rolledBack = past
    ? messages.findLast((message) => message.decision === "rolledback" && message.rollback)
    : undefined;
  const subtitle =
    view === "history"
      ? "Все диалоги проекта"
      : past && first?.author && first.at
        ? `${first.author.id === me?.id ? "Вы" : first.author.name} · ${when(new Date(first.at).toISOString(), Date.now()).group.toLowerCase()}, ${new Date(first.at).toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" })}`
        : "Видит страницу и выделение";
  // What «Применить снова» applies: answers not on the page, made for the
  // page as it is now (others were made for its earlier version).
  const pageDoc = useActivePage((state) => state.doc);
  const notOnPage = messages.filter(
    (message) => (message.proposal?.edits.length ?? 0) > 0 && message.decision !== "applied",
  );
  const schema = currentPageSchema(pageDoc);
  const notApplied = notOnPage.filter((message) => !reapplyBlocked(message, schema));
  const staleNote = notApplied.length < notOnPage.length ? STALE_EDITS : null;

  // The latest saved conversation on this page comes back after a reload.
  const restore = useAgent((state) => state.restore);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per page
  useEffect(() => {
    void restore({ api, projectId, pageId });
  }, [pageId]);

  const send = (text: string) => {
    const question = text.trim() || (files.length > 0 ? "Посмотри прикреплённые файлы." : "");
    if (!question) return;
    // While the agent works, a message is a correction: it stops that answer
    // (what it applied stays) and asks again.
    ask({
      api,
      projectId,
      pageId,
      text: question,
      selection: selectedIds,
      attachments: files,
      ...(me && { author: { id: me.id, name: me.name } }),
      canEdit,
      background,
    });
    setDraft("");
    setFiles([]);
  };

  const attach = async (picked: Iterable<File>) => {
    for (const file of picked) {
      const result = await readAttachment(file);
      if (!result.ok) {
        toast.error("Файл не прикреплён", { description: result.error });
        continue;
      }
      setFiles((list) => {
        if (list.length >= MAX_AGENT_ATTACHMENTS) {
          toast.error("Файл не прикреплён", {
            description: `Не больше ${MAX_AGENT_ATTACHMENTS} файлов в сообщении`,
          });
          return list;
        }
        // The same text file again replaces it; pictures (pasted screenshots
        // are all «image.png») get a number instead.
        if (!isImageAttachment(result.file)) {
          return [...list.filter((item) => item.name !== result.file.name), result.file];
        }
        return [...list, { ...result.file, name: uniqueName(result.file.name, list) }];
      });
    }
  };

  // An element picked in «Упомянуть элемент» goes in at the caret.
  const mention = (node: StyledNode) => {
    const token = `@[${node.id.slice(0, 8)}] `;
    const el = field.current;
    const at = el?.selectionStart ?? draft.length;
    const before = draft.slice(0, at);
    const next = `${before}${before && !/\s$/.test(before) ? " " : ""}${token}${draft.slice(at)}`;
    setDraft(next);
    requestAnimationFrame(() => el?.focus());
  };

  // Follow the answer as it streams in.
  const lastText = messages.at(-1)?.text;
  // …and once its result card and steps show (they come after the words).
  const lastDone = `${messages.at(-1)?.streaming}:${messages.at(-1)?.decision}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on every new piece
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, lastText, lastDone]);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send(draft);
    }
  };

  const box = useOutline((state) => state.agent);
  const self = useRef<HTMLElement>(null);
  const { onMoveStart, onResizeStart } = useWindowBox(() => self.current?.parentElement ?? null);
  // Kept inside the canvas when it gets smaller.
  useEffect(() => {
    const parent = self.current?.parentElement;
    if (!parent) return;
    const keepInside = () => {
      const current = useOutline.getState().agent;
      const next = clampWindow(current, parent.getBoundingClientRect());
      if (next.width !== current.width || next.right !== current.right || next.top !== current.top)
        useOutline.getState().setAgent(next);
    };
    keepInside();
    const observer = new ResizeObserver(keepInside);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);

  return (
    <aside
      ref={self}
      aria-label="Агент"
      style={{ right: box.right, top: box.top, bottom: WINDOW_BOTTOM, width: box.width }}
      className="absolute z-30 flex flex-col overflow-hidden rounded-[14px] border bg-sidebar shadow-[0_18px_48px_rgb(40_33_29/.22),0_2px_6px_rgb(40_33_29/.08)]"
      onKeyDown={(event) => {
        // Esc folds the window (not while a popover inside is open: it closes that).
        const inPopover = (event.target as HTMLElement).closest('[role="dialog"]');
        if (event.key === "Escape" && !event.defaultPrevented && !inPopover) {
          event.preventDefault();
          onCollapse();
        }
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        setDropping(false);
        void attach(event.dataTransfer.files);
      }}
    >
      {dropping && (
        <div className="pointer-events-none absolute inset-2 z-10 flex items-center justify-center rounded-xl border-2 border-ring border-dashed bg-sidebar/90 px-6 text-center text-[13px] text-muted-foreground">
          Отпустите, чтобы прикрепить файл к вопросу
        </div>
      )}
      {/* The left edge changes the width. */}
      <div
        aria-hidden="true"
        onPointerDown={onResizeStart}
        className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-ew-resize"
      />
      <div
        title="Перетащите, чтобы переместить окно"
        onPointerDown={onMoveStart}
        className="flex shrink-0 cursor-grab items-center gap-1.5 border-sidebar-border border-b py-2 pr-1.5 pl-2 active:cursor-grabbing"
      >
        <Icon icon={IconGripVertical} className="size-4 shrink-0 text-muted-foreground/70" />
        {(view === "history" || past) && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Назад к диалогу"
            title="Назад"
            onClick={() => {
              if (view === "history") setView("chat");
              else reset(pageId);
            }}
          >
            <Icon icon={IconArrowLeft} />
          </Button>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-semibold text-[13px] leading-tight">{title}</span>
          <span className="truncate text-[11.5px] text-muted-foreground" title={sharedNote}>
            {subtitle}
          </span>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="История диалогов"
          title="История диалогов"
          aria-pressed={view === "history"}
          onClick={() => setView(view === "history" ? "chat" : "history")}
          className="aria-pressed:bg-primary/13 aria-pressed:text-primary"
        >
          <Icon icon={IconHistory} />
        </Button>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Новый диалог"
                disabled={messages.length === 0}
                onClick={() => {
                  reset(pageId);
                  setView("chat");
                  field.current?.focus();
                }}
              />
            }
          >
            <Icon icon={IconPlus} />
          </TooltipTrigger>
          <TooltipContent>Новый диалог</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Свернуть в кружок"
                onClick={onCollapse}
              />
            }
          >
            <Icon icon={IconMinus} />
          </TooltipTrigger>
          <TooltipContent>
            Свернуть <Kbd>Esc</Kbd>
          </TooltipContent>
        </Tooltip>
      </div>
      {view === "history" ? (
        <HistoryView
          projectId={projectId}
          pageId={pageId}
          onOpen={(item) => {
            setView("chat");
            // Not opened: said, unless something else was chosen meanwhile (null).
            void open({ api, projectId, pageId: item.pageId, id: item.id }).then((opened) => {
              if (opened === false) {
                toast.error("Не удалось открыть диалог", {
                  description: "Его могли удалить, или нет связи с сервером.",
                });
              }
            });
            if (item.pageId !== pageId) void navigate(projectPath(projectId, item.pageId));
          }}
        />
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col gap-3.5 px-3 py-3.5">
            {messages.length === 0 && (
              <Intro
                onPick={send}
                canEdit={canEdit}
                selected={selectedName}
                onCompose={() => {
                  setDraft("Построй схему по этому docker-compose");
                  picker.current?.click();
                }}
              />
            )}
            {rolledBack?.rollback && (
              <div className="flex items-start gap-2 rounded-lg bg-warning/10 px-2.5 py-2 text-[12px] text-warning leading-snug">
                <Icon icon={IconRotate} className="mt-px size-3.5 shrink-0" />
                <span>
                  Правки этого диалога откатил(а) {rolledBack.rollback.by}{" "}
                  {when(rolledBack.rollback.at, Date.now()).group.toLowerCase()} в{" "}
                  {new Date(rolledBack.rollback.at).toLocaleTimeString("ru", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
            )}
            {messages.map((message, index) =>
              message.role === "user" ? (
                <div
                  key={message.id}
                  className="flex max-w-[86%] flex-col items-end gap-1 self-end"
                >
                  {message.author && message.at && (past || message.author.id !== me?.id) && (
                    <span className="text-[11px] text-muted-foreground">
                      {message.author.id === me?.id ? "Вы" : message.author.name} ·{" "}
                      {new Date(message.at).toLocaleTimeString("ru", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  )}
                  <div className="whitespace-pre-line rounded-[10px_10px_2px_10px] bg-primary/10 px-2.5 py-2 text-[13px] leading-snug">
                    <Inlines inlines={parseInline(message.text)} nodes={nodes} />
                    {message.attachments && message.attachments.length > 0 && (
                      <span className="mt-1.5 flex flex-wrap gap-1 whitespace-normal">
                        {message.attachments.map((file) => {
                          const url = imageUrl(file);
                          return url ? (
                            <img
                              key={file.name}
                              src={url}
                              alt={file.name}
                              title={file.name}
                              className="max-h-28 max-w-full rounded-md border bg-card object-contain"
                            />
                          ) : (
                            <AttachmentChip key={file.name} file={file} />
                          );
                        })}
                      </span>
                    )}
                    {message.selected !== undefined && (
                      <span className="mt-1 block text-[11px] text-muted-foreground">
                        Выделено: {message.selected}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <Answer
                  key={message.id}
                  message={message}
                  nodes={nodes}
                  last={index === messages.length - 1}
                  onStep={send}
                  pageId={pageId}
                  canEdit={canEdit}
                />
              ),
            )}
            {past && !busy && (
              <div className="flex flex-wrap gap-1.5">
                {canEdit && notApplied.length > 0 && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      for (const message of notApplied) reapply(pageId, message.id);
                    }}
                  >
                    Применить снова
                  </Button>
                )}
                <Button variant="ghost" onClick={() => field.current?.focus()}>
                  Продолжить диалог
                </Button>
                {canEdit && staleNote && (
                  <span className="w-full text-[12px] text-muted-foreground leading-snug">
                    {staleNote}: применить снова нельзя.
                  </span>
                )}
              </div>
            )}
            <div ref={end} />
          </div>
        </ScrollArea>
      )}
      {view === "chat" && (
        <div className="flex shrink-0 flex-col gap-2 border-sidebar-border border-t px-3 pt-2.5 pb-3">
          <div className="flex flex-wrap gap-1">
            <ScopeChip>{pageName}</ScopeChip>
            {busy && workPlace ? (
              <ScopeChip active>Фрейм {workPlace}</ScopeChip>
            ) : selectedIds.length > 0 ? (
              <ScopeChip active>Выделено: {selectedName ?? selectedIds.length}</ScopeChip>
            ) : (
              <ScopeChip>Вся страница</ScopeChip>
            )}
          </div>
          <div className="flex min-h-19 flex-col gap-1.5 rounded-[9px] border border-input bg-card py-2 pr-2 pl-2.5 inset-shadow-field focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20">
            {files.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {files.map((file) => (
                  <AttachmentChip
                    key={file.name}
                    file={file}
                    onRemove={() => setFiles((list) => list.filter((item) => item !== file))}
                  />
                ))}
              </div>
            )}
            <textarea
              ref={field}
              value={draft}
              rows={2}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
              onPaste={(event) => {
                if (event.clipboardData.files.length === 0) return;
                event.preventDefault();
                void attach(event.clipboardData.files);
              }}
              placeholder={
                past
                  ? "Продолжить этот диалог…"
                  : busy
                    ? "Агент работает… можно дописать уточнение"
                    : canEdit
                      ? "Попросите нарисовать или изменить схему…"
                      : "Спросите о схеме…"
              }
              aria-label="Сообщение агенту"
              className="max-h-40 min-h-0 flex-1 resize-none bg-transparent text-[13px] leading-snug outline-none [field-sizing:content] placeholder:text-muted-foreground"
            />
            <div className="flex items-center gap-0.5">
              <input
                ref={picker}
                type="file"
                multiple
                accept={ATTACH_ACCEPT}
                hidden
                onChange={(event) => {
                  if (event.target.files) void attach([...event.target.files]);
                  event.target.value = "";
                }}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Прикрепить файл: схема, скриншот, docker-compose, Terraform"
                title="Прикрепить файл: схема, скриншот, docker-compose, Terraform"
                onClick={() => picker.current?.click()}
              >
                <Icon icon={IconPaperclip} />
              </Button>
              <MentionButton nodes={nodes} onPick={mention} />
              <span className="flex-1" />
              {busy ? (
                <Button
                  variant="secondary"
                  size="icon-sm"
                  aria-label="Остановить"
                  onClick={() => stop(pageId)}
                >
                  <Icon icon={IconPlayerStopFilled} />
                </Button>
              ) : (
                <Button
                  size="icon-sm"
                  aria-label="Отправить"
                  disabled={!draft.trim() && files.length === 0}
                  onClick={() => send(draft)}
                >
                  <Icon icon={IconArrowUp} />
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}

function ScopeChip({ active, children }: { active?: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] max-w-full items-center truncate rounded-md border px-2 font-medium text-[11.5px]",
        active ? "border-transparent bg-ring/12 text-ring" : "bg-card text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

// The new conversation: what the agent can do, with suggestions about the
// selected element (when one is selected) and about the whole diagram.
function Intro({
  onPick,
  onCompose,
  canEdit,
  selected,
}: {
  onPick(text: string): void;
  // «Построй схему из docker-compose…»: pick a file, then ask.
  onCompose(): void;
  canEdit: boolean;
  selected: string | null;
}) {
  const suggestion = (text: string, onClick = () => onPick(text)) => (
    <button
      key={text}
      type="button"
      className="flex min-h-8 w-full items-center rounded-lg border bg-card px-2.5 py-1.5 text-left text-[12.5px] outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
      onClick={onClick}
    >
      {text}
    </button>
  );
  const group = (title: string, items: ReactNode[]) => (
    <div className="flex flex-col gap-1.5">
      <span className="px-0.5 font-semibold text-[11px] text-muted-foreground">{title}</span>
      {items}
    </div>
  );
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-col items-center gap-2 px-1 pt-2.5 pb-1 text-center">
        <span className="flex size-10 items-center justify-center rounded-xl bg-primary/12 text-primary">
          <Icon icon={IconSparkles} className="size-5" />
        </span>
        <span className="font-semibold text-[15px]">Чем помочь со схемой?</span>
        <span className="text-[12px] text-muted-foreground leading-snug">
          {canEdit
            ? "Агент видит эту страницу и выделение. Правки применяются сразу, любую можно откатить."
            : "Агент видит эту страницу и выделение и отвечает на вопросы о схеме."}
        </span>
      </div>
      {selected &&
        group(`Про «${selected}»`, [
          suggestion("Объясни, что делает этот блок"),
          ...(canEdit ? [suggestion("Подпиши его связи")] : []),
          suggestion("Найди похожие блоки на схеме"),
        ])}
      {group("Про всю схему", [
        suggestion("Проверь схему на ошибки"),
        ...(canEdit
          ? [
              suggestion("Подпиши линии без подписей"),
              suggestion("Построй схему из docker-compose…", onCompose),
            ]
          : [suggestion("Опиши схему в двух абзацах")]),
      ])}
    </div>
  );
}
