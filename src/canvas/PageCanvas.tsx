import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconArrowRight,
  IconBinaryTree2,
  IconBracketsContain,
  IconCircle,
  IconCirclePlus,
  IconFrame,
  IconLayoutRows,
  IconLine,
  IconLock,
  IconNote,
  IconNotes,
  IconPhotoDown,
  IconPointer,
  IconSquare,
  IconTableColumn,
  IconTriangle,
  IconUserPlus,
  IconZoomIn,
  IconZoomOut,
} from "@tabler/icons-react";
import { useTheme } from "next-themes";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "react-oidc-context";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { AgentBubble, type BubbleStatus } from "@/agent/AgentBubble";
import { AgentCommand } from "@/agent/AgentCommand";
import { AgentPanel } from "@/agent/AgentPanel";
import { agentWork, partialEdits } from "@/agent/activity";
import { canRollBack, pendingAsk, registerApplier, useAgent } from "@/agent/agent-store";
import { writeEdits } from "@/agent/edits";
import { CHANGES, plural } from "@/agent/Proposal";
import { useAgentBackground } from "@/agent/useAgentBackground";
import { parseWork, stepStates } from "@/agent/work";
import { useApi } from "@/api/ApiProvider";
import {
  useAgentStatus,
  useMembers,
  usePage,
  usePresets,
  useProject,
  useSetProjectCover,
  useUploadAssets,
} from "@/api/queries";
import type { Project } from "@/api/types";
import { readNodes } from "@/canvas/doc";
import type { Box } from "@/canvas/geometry";
import { COLLAB_URL } from "@/collab/config";
import { useCollabDoc } from "@/collab/useCollabDoc";
import { useMe } from "@/collab/usePresence";
import { StateIcon, StateScreen } from "@/components/brand";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DiagramPasteBar } from "@/diagram/DiagramPasteBar";
import type { DiagramFormat } from "@/diagram/detect";
import { ProjectPreview } from "@/home/ProjectPreview";
import { coverFrameId, projectFrames } from "@/home/thumbnails";
import { download } from "@/lib/download";
import { toastError } from "@/lib/notify";
import { userColor } from "@/lib/user-color";
import { useOutline, useSection } from "@/project/outline-store";
import { useActivePage } from "./active-page";
import { BlockMiniBar } from "./BlockMiniBar";
import { CanvasMenu } from "./CanvasMenu";
import { DeleteUsedDialog } from "./DeleteUsedDialog";
// Type-only: the editor (and Pixi.js) load lazily in their own chunk.
import type { CanvasEditor, CursorUser, EditorState, Tool } from "./editor";
import { pngFileName } from "./export-name";
import { FrameTypeList } from "./FrameTypeMenu";
import { FLOW_INFO, FLOW_KINDS, type FlowKind, isFlowKind } from "./flow";
import { ASSET_DRAG_TYPE } from "./IconLibrary";
import { loadIconStyle } from "./icon-style";
import { MindEditInput } from "./MindEditInput";
import { MIND_LAYOUT_INFO, MIND_LAYOUTS } from "./mindmap";
import { ProjectStylePanel } from "./ProjectStylePanel";
import { QuickInsert } from "./QuickInsert";
import { SequenceText } from "./SequenceText";
import { SHAPE_DRAG_TYPE, ShapeGlyph } from "./ShapeGlyph";
import { LastShapeButton, ShapeLibraryButton } from "./ShapeLibrary";
import { type StyleTarget, selectionCaption } from "./StylePanel";
import { type ShapeId, shapeInfo } from "./shapes";
import { noteWhen, type StickerNote } from "./sticker";
import { type NodeStyle, parseStyleObject } from "./style";
import { useDefaultStyle } from "./style-defaults";
import { TextToolbar } from "./TextToolbar";
import { useParagraphState } from "./text-editing";

// Shown only while the page is not synced (when it is, there is no pill).
const STATUS: Record<"connecting" | "disconnected", string> = {
  connecting: "Подключение…",
  disconnected: "Переподключение…",
};

// A small rounded chip on the canvas (connection status, read-only).
function StatusPill({ children }: { children: ReactNode }) {
  return (
    <span className="flex h-6.5 items-center gap-1.75 rounded-full border bg-card px-2.5 text-xs text-muted-foreground shadow-control">
      {children}
    </span>
  );
}

const TOOLS: { tool: Tool; label: string; shortcut: string; icon: typeof IconPointer }[] = [
  { tool: "select", label: "Выделение", shortcut: "V", icon: IconPointer },
  { tool: "frame", label: "Фрейм", shortcut: "F", icon: IconFrame },
  { tool: "rect", label: "Прямоугольник", shortcut: "R", icon: IconSquare },
  { tool: "ellipse", label: "Эллипс", shortcut: "O", icon: IconCircle },
  { tool: "triangle", label: "Треугольник", shortcut: "T", icon: IconTriangle },
  { tool: "line", label: "Линия", shortcut: "L", icon: IconLine },
  { tool: "sticker", label: "Стикер", shortcut: "S", icon: IconNote },
];

// A data model's tools: tables instead of the basic shapes.
const ER_TOOLS: typeof TOOLS = [
  ...TOOLS.slice(0, 2),
  { tool: "table", label: "Таблица", shortcut: "T", icon: IconTableColumn },
  ...TOOLS.slice(5),
];

// A sequence diagram's tools: actions on the diagram of the sheet.
const SEQUENCE_ACTIONS = [
  { key: "P", label: "Участник", icon: IconUserPlus, run: (e: CanvasEditor) => e.addParticipant() },
  {
    key: "M",
    label: "Сообщение",
    icon: IconArrowRight,
    run: (e: CanvasEditor) => e.addSeqMessage(),
  },
  {
    key: "G",
    label: "Фрагмент",
    icon: IconBracketsContain,
    run: (e: CanvasEditor) => e.wrapSeq("alt"),
  },
  { key: "N", label: "Заметка", icon: IconNotes, run: (e: CanvasEditor) => e.addSeqNote() },
] as const;

// A flowchart's tools: its steps instead of the basic shapes.
const FLOW_TOOLS: typeof TOOLS = [...TOOLS.slice(0, 2), ...TOOLS.slice(5)];

const ZOOM_STEP = 1.25;

// The page's infinite canvas: opens the page document with the user's
// permissions and mounts the Pixi editor on it. `canEdit` (the project role)
// decides up front whether the properties panel is shown, so viewers don't see
// it flash while the connection authenticates.
export function PageCanvas({
  projectId,
  pageId,
  canEdit,
}: {
  projectId: string;
  pageId: string;
  canEdit: boolean;
}) {
  const { doc, status, readOnly, awareness } = useCollabDoc(`page:${pageId}`, COLLAB_URL);
  const me = useMe();
  const cursorUser = useMemo<CursorUser | null>(
    () => (me ? { id: me.id, name: me.name, color: userColor(me.id).solid } : null),
    [me],
  );
  const presence = useRef({ awareness, cursorUser });
  presence.current = { awareness, cursorUser };
  const pageName = usePage(projectId, pageId).data?.name;
  const members = useMembers(projectId);
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const project = useProject(projectId).data;
  // The project's named styles: a legend lists the blocks that wear one.
  const presetData = usePresets(projectId).data;
  const presets = useMemo(
    () =>
      (presetData ?? []).map((preset) => ({
        id: preset.id,
        name: preset.name,
        style: parseStyleObject(preset.style),
      })),
    [presetData],
  );
  // For stamps and links between sheets: the project's name and every
  // page's sheets (top-level frames, from their thumbnails).
  const projectInfo = useMemo(
    () => ({
      name: project?.name ?? "",
      pageId,
      pages: (project?.pages ?? []).map((page) => ({
        id: page.id,
        frames: (page.preview?.frames ?? []).map((frame) => ({ id: frame.id, name: frame.name })),
      })),
    }),
    [project, pageId],
  );
  const projectInfoRef = useRef(projectInfo);
  projectInfoRef.current = projectInfo;
  useEffect(() => {
    editorRef.current?.setProjectInfo(projectInfo);
  }, [projectInfo]);
  const presetsRef = useRef(presets);
  presetsRef.current = presets;
  useEffect(() => {
    editorRef.current?.setPresets(presets);
  }, [presets]);
  const setCover = useSetProjectCover(projectId);
  const api = useApi();
  const uploadAssets = useUploadAssets(projectId);
  const dark = useTheme().resolvedTheme === "dark";
  const propertiesOpen = useSection("properties").open;
  const agentWindow = useOutline((state) => state.agent.open);
  const agentHintSeen = useOutline((state) => state.agentHintSeen);
  const agentOn = useAgentStatus().data?.enabled === true;
  const agentOnRef = useRef(agentOn);
  agentOnRef.current = agentOn;
  // Editing waits for authentication: until then we don't know whether the
  // connection is read-only, and the server would drop a viewer's edits anyway.
  const locked = readOnly || status !== "synced";

  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<CanvasEditor | null>(null);
  const [defaultStyle, updateDefaultStyle] = useDefaultStyle();
  const userIdRef = useRef<string | undefined>(undefined);
  userIdRef.current = useAuth().user?.profile.sub;
  // The shape library popover and the quick insert (canvas px) are open.
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [frameMenu, setFrameMenu] = useState(false);
  const [quickAt, setQuickAt] = useState<{ x: number; y: number } | null>(null);
  // The agent's ⌘K bar (canvas px: under the selection).
  const [command, setCommand] = useState<{
    around: { x: number; y: number; width: number; height: number } | null;
  } | null>(null);
  // Diagram code pasted on the canvas (the offer to put it in as a diagram).
  const [pasted, setPasted] = useState<{ text: string; format: DiagramFormat } | null>(null);
  // The paragraphs under the caret while a block's text is edited.
  const paragraph = useParagraphState((state) => state.paragraph);
  const savePng = async () => {
    try {
      const frame = editorRef.current?.soleFrame();
      const blob = await editorRef.current?.exportPng();
      if (!blob) {
        toast.info(frame ? "Нечего сохранять: фрейм пуст" : "Нечего сохранять: на странице пусто");
        return;
      }
      download(blob, pngFileName(frame?.name ?? pageName));
    } catch (error) {
      toastError(error, "Не удалось сохранить PNG");
    }
  };
  // The editor's ⇧⌘E handler is set up once; it calls the latest savePng.
  const savePngRef = useRef(savePng);
  savePngRef.current = savePng;
  const loadAsset = useRef((id: string) => api.getBlob(`/projects/${projectId}/assets/${id}`));
  loadAsset.current = (id: string) => api.getBlob(`/projects/${projectId}/assets/${id}`);
  // Images pasted onto selected shapes go to the library first.
  const uploadImages = useRef(async (_files: File[]): Promise<string[]> => []);
  uploadImages.current = async (files: File[]) => {
    try {
      const records = await uploadAssets.mutateAsync(files);
      return records.map((record) => record.id);
    } catch (error) {
      toastError(error, "Не удалось загрузить картинку");
      return [];
    }
  };
  const initial = useRef({ locked, dark, defaultStyle });
  initial.current = { locked, dark, defaultStyle };
  // The scenario's text beside a selected sequence diagram.
  const [sequenceText, setSequenceText] = useState(false);
  // The outline beside a selected mind map, and the toolbar's structure menu.
  const [mindText, setMindText] = useState(false);
  const [structureMenu, setStructureMenu] = useState(false);
  const [state, setState] = useState<EditorState>({
    tool: "select",
    shapeKind: "database",
    frameType: "schema",
    sheetType: "schema",
    sheetHover: null,
    deleteUsed: null,
    mindEdit: null,
    selection: null,
    zoom: 1,
    editing: null,
    canUndo: false,
    canRedo: false,
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!doc || !host) {
      return;
    }
    let editor: CanvasEditor | null = null;
    let cancelled = false;
    void import("./editor").then(({ CanvasEditor }) => {
      if (cancelled) {
        return;
      }
      editor = new CanvasEditor(host, doc, {
        readOnly: initial.current.locked,
        dark: initial.current.dark,
        defaultStyle: initial.current.defaultStyle,
        onChange: setState,
        onExport: () => void savePngRef.current(),
        loadAsset: (id) => loadAsset.current(id),
        uploadImages: (files) => uploadImages.current(files),
        iconStyle: () => loadIconStyle(userIdRef.current),
        onNotice: (message) => toast.info(message),
        onOpenSheet: (page, frame) =>
          navigateRef.current(`/projects/${projectId}/pages/${page}?frame=${frame}`),
        onShapeLibrary: () => setLibraryOpen(true),
        onQuickInsert: (screen) => setQuickAt(screen),
        onCommand: () => {
          if (!agentOnRef.current || !editor) return;
          setCommand({ around: editor.selectionScreenBox() });
        },
        onDiagramPaste: (text, format) => setPasted({ text, format }),
        // Opens where this page was left.
        camera: useOutline.getState().views[pageId],
        onCamera: (camera) => useOutline.getState().setView(pageId, camera),
      });
      editorRef.current = editor;
      editor.setPresets(presetsRef.current);
      editor.setProjectInfo(projectInfoRef.current);
      editor.setAwareness(presence.current.awareness, presence.current.cursorUser);
      useActivePage.getState().set({ pageId, doc, editor });
      void editor.mount();
    });
    return () => {
      cancelled = true;
      editor?.destroy();
      editorRef.current = null;
      if (useActivePage.getState().editor === editor) {
        useActivePage.getState().set({ pageId: null, doc: null, editor: null, selectedIds: [] });
      }
    };
  }, [doc, pageId, projectId]);

  useEffect(() => {
    editorRef.current?.setAwareness(awareness, cursorUser);
  }, [awareness, cursorUser]);

  // Opened from a project card on a frame (?frame=<id>): once the page is in,
  // fit that frame to the view and drop the parameter.
  const [searchParams, setSearchParams] = useSearchParams();
  const focusFrame = searchParams.get("frame");
  useEffect(() => {
    if (!focusFrame || status !== "synced") {
      return;
    }
    // The editor loads lazily and reads the document after mounting: wait for
    // the frame to be there (a few seconds at most).
    const started = Date.now();
    const timer = window.setInterval(() => {
      const editor = editorRef.current;
      if (!editor?.hasNode(focusFrame)) {
        if (Date.now() - started > 5000) {
          window.clearInterval(timer);
        }
        return;
      }
      window.clearInterval(timer);
      editor.focus([focusFrame]);
      setSearchParams(
        (params) => {
          params.delete("frame");
          return params;
        },
        { replace: true },
      );
    }, 50);
    return () => window.clearInterval(timer);
  }, [focusFrame, status, setSearchParams]);

  // The agent writes its edits into this page as they come (editors); edits
  // that waited for it (it was left meanwhile) come in when it registers.
  const conversation = useAgent((agent) => agent.conversations[pageId]);
  const activeEditor = useActivePage((page) => page.editor);
  // Right after a page switch the previous page's editor is still active.
  const ownEditor = useActivePage((page) => page.pageId === pageId);
  const agentBackground = useAgentBackground();
  useEffect(() => {
    if (!activeEditor || !ownEditor || !canEdit || readOnly) return;
    return registerApplier(pageId, {
      write: (edits, ids, first, newStep) =>
        activeEditor.applyAgentEdits(
          (target) => writeEdits(target, edits, ids, initial.current.defaultStyle, first),
          newStep,
        ),
      rollback: (records) => activeEditor.rollbackAgentEdits(records),
      show: (ids) => activeEditor.showAgentEdits(ids),
    });
  }, [activeEditor, ownEditor, pageId, canEdit, readOnly]);
  // While it works and while it waits for an answer, the agent is shown at
  // work (to me and to others) and its area is closed to others' edits.
  const lastAnswer = conversation?.at(-1);
  const asking = useMemo(() => pendingAsk(conversation), [conversation]);
  const drafting =
    canEdit && !readOnly && lastAnswer?.role === "assistant" && lastAnswer.streaming
      ? lastAnswer.text
      : null;
  const askedEdits = canEdit && !readOnly ? asking?.message.proposal?.edits : undefined;
  const work = useMemo(() => {
    if (!doc || (drafting === null && !asking)) return null;
    const edits = drafting !== null ? partialEdits(drafting) : (askedEdits ?? []);
    return agentWork(readNodes(doc), edits);
  }, [doc, drafting, asking, askedEdits]);
  useEffect(() => {
    activeEditor?.setAgent(work);
  }, [activeEditor, work]);
  // The open window does not cover what the agent works on.
  const workBox = work?.box ? JSON.stringify(work.box) : "";
  useEffect(() => {
    const box = workBox ? (JSON.parse(workBox) as Box) : null;
    const agentBox = useOutline.getState().agent;
    if (!box || !agentBox.open) return;
    activeEditor?.revealBox(box, { right: agentBox.right + agentBox.width + 16 });
  }, [workBox, activeEditor]);
  useEffect(() => () => activeEditor?.setAgent(null), [activeEditor]);

  // The agent's window (⌘J) or, folded, its bubble with what it is doing.
  const [agentDone, setAgentDone] = useState<string | null>(null);
  const openAgent = useCallback((open: boolean) => {
    const outline = useOutline.getState();
    outline.setAgent({ open });
    if (open) {
      outline.setAgentHintSeen();
      setAgentDone(null);
    }
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!agentOnRef.current || event.shiftKey || event.altKey) return;
      if ((event.metaKey || event.ctrlKey) && event.code === "KeyJ") {
        event.preventDefault();
        openAgent(!useOutline.getState().agent.open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openAgent]);
  const streaming = lastAnswer?.role === "assistant" && lastAnswer.streaming === true;
  // An answer that came while the window was folded: the bubble says so.
  const wasStreaming = useRef(false);
  useEffect(() => {
    if (wasStreaming.current && !streaming && lastAnswer && !lastAnswer.error) {
      if (!useOutline.getState().agent.open) {
        const count = lastAnswer.proposal?.edits.length ?? 0;
        setAgentDone(count > 0 ? `${count} ${plural(count, CHANGES)}` : "ответ готов");
      }
    }
    wasStreaming.current = streaming;
  }, [streaming, lastAnswer]);
  const workDetail = useMemo(() => {
    if (!streaming || !lastAnswer) return "отвечает";
    const parsed = parseWork(lastAnswer.text);
    const now = stepStates(parsed, true).indexOf("now");
    const label = work?.box ? work.label : "работает";
    if (parsed.plan.length > 0 && now >= 0) {
      return `${label} · шаг ${now + 1} из ${parsed.plan.length}`;
    }
    return parsed.plan.length > 0 || parsed.blocks.length > 0 ? label : "отвечает";
  }, [streaming, lastAnswer, work]);
  const bubble: BubbleStatus = streaming
    ? { kind: "working", detail: workDetail }
    : asking
      ? { kind: "ask", detail: work?.place ? `1 вопрос про ${work.place}` : "1 вопрос" }
      : agentDone
        ? {
            kind: "done",
            detail: agentDone,
            ...(lastAnswer &&
              canRollBack(lastAnswer.id) && {
                onRollback: () => {
                  useAgent.getState().rollBack(pageId, lastAnswer.id, me?.name ?? "Вы");
                  setAgentDone(null);
                },
              }),
          }
        : agentHintSeen
          ? { kind: "idle" }
          : { kind: "hint" };

  // The selection, for the sidebar's page outline.
  const selectedIds = state.selection?.ids;
  useEffect(() => {
    useActivePage.getState().set({ selectedIds: selectedIds ?? [] });
  }, [selectedIds]);

  useEffect(() => {
    editorRef.current?.setReadOnly(locked);
  }, [locked]);

  useEffect(() => {
    editorRef.current?.setDark(dark);
  }, [dark]);

  useEffect(() => {
    editorRef.current?.setDefaultStyle(defaultStyle);
  }, [defaultStyle]);

  // «Обложка проекта» for one selected top-level frame.
  const selected = state.selection;
  const coverFrame =
    selected?.ids.length === 1 && selected.types[0] === "frame" && selected.topLevel
      ? selected.ids[0]
      : undefined;
  const coverControl =
    coverFrame && project
      ? (() => {
          const current = coverFrameId(project);
          const explicit = current !== null && current === project.coverFrameId;
          const on = current === coverFrame;
          return {
            on,
            locked: on && !explicit,
            onChange: (next: boolean) =>
              setCover.mutate(next ? coverFrame : null, {
                onError: (error) => toastError(error, "Не удалось сменить обложку"),
              }),
          };
        })()
      : undefined;

  // The properties panel (editors); the agent floats over the canvas.
  const showProperties = canEdit && !readOnly && propertiesOpen;
  const askAgent = (text: string) => {
    setCommand(null);
    openAgent(true);
    useAgent.getState().ask({
      api,
      projectId,
      pageId,
      text,
      selection: state.selection?.ids ?? [],
      canEdit: canEdit && !readOnly,
      background: agentBackground,
    });
  };

  const changeStyle = (patch: Partial<NodeStyle>) => {
    updateDefaultStyle(patch);
    editorRef.current?.applyStyle(patch);
  };

  if (status === "unauthorized") {
    return (
      <StateScreen
        media={
          <StateIcon>
            <Icon icon={IconLock} />
          </StateIcon>
        }
        title="Страница удалена или доступ закрыт"
        description="Выберите другую страницу или попросите владельца проекта открыть доступ."
      />
    );
  }

  return (
    <div className="flex h-full">
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <ContextMenu disabled={locked}>
          <ContextMenuTrigger
            render={
              <div
                ref={hostRef}
                role="application"
                aria-label="Холст страницы"
                className="absolute inset-0"
                // Images dragged from the library (sidebar) onto a shape.
                onDragOver={(event) => {
                  const types = event.dataTransfer.types;
                  if (
                    !locked &&
                    (types.includes(ASSET_DRAG_TYPE) || types.includes(SHAPE_DRAG_TYPE))
                  ) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "copy";
                  }
                }}
                onDrop={(event) => {
                  // A shape from the library: put it where it was dropped.
                  const shape = event.dataTransfer.getData(SHAPE_DRAG_TYPE) as ShapeId;
                  if (shape && !locked) {
                    event.preventDefault();
                    editorRef.current?.dropShape(event.clientX, event.clientY, shape);
                    setLibraryOpen(false);
                    return;
                  }
                  const assetId = event.dataTransfer.getData(ASSET_DRAG_TYPE);
                  if (!assetId || locked) {
                    return;
                  }
                  event.preventDefault();
                  if (!editorRef.current?.dropIcon(event.clientX, event.clientY, assetId)) {
                    toast.info("Перетащите картинку на блок");
                  }
                }}
              />
            }
          />
          <CanvasMenu
            selection={state.selection}
            onGroup={() => editorRef.current?.groupSelection()}
            onUngroup={() => editorRef.current?.ungroupSelection()}
            onDuplicate={() => editorRef.current?.duplicateSelection()}
            onArrange={(op) => editorRef.current?.arrangeSelection(op)}
            onDelete={() => editorRef.current?.deleteSelection()}
            onAddZone={() => editorRef.current?.addZone()}
            onAddLanes={() => editorRef.current?.addLanes()}
            onDuplicateAsRef={() => editorRef.current?.duplicateAsRef()}
          />
        </ContextMenu>

        {sequenceText && state.selection?.sequence && state.selection.ids.length === 1 && (
          <SequenceText
            key={state.selection.ids[0]}
            text={state.selection.sequence.text}
            lines={state.selection.sequence.lines}
            picked={
              state.selection.sequence.item?.id ?? state.selection.sequence.participant?.id ?? null
            }
            readOnly={locked}
            onChange={(text) => editorRef.current?.setSequenceText(text) ?? []}
            onImport={(text) => editorRef.current?.importPlantUml(text) ?? []}
            onPick={(id) => {
              const sequence = state.selection?.sequence;
              if (!id || !sequence) return;
              editorRef.current?.selectSeq(
                sequence.settings.participants.some((p) => p.id === id)
                  ? { participant: id }
                  : { item: id },
              );
            }}
            onClose={() => setSequenceText(false)}
          />
        )}
        {mindText && state.selection?.mindmap && state.selection.ids.length === 1 && (
          <SequenceText
            key={state.selection.ids[0]}
            title="Конспект · Markdown"
            format="markdown"
            text={state.selection.mindmap.text}
            lines={state.selection.mindmap.lines}
            picked={state.selection.mindmap.picked?.node.id ?? null}
            readOnly={locked}
            onChange={(text) => {
              editorRef.current?.setMindOutline(text);
              return [];
            }}
            onPick={(id) => id && editorRef.current?.selectMind(id)}
            onClose={() => setMindText(false)}
          />
        )}
        {state.mindEdit && (
          <MindEditInput
            key={state.mindEdit.item}
            edit={state.mindEdit}
            onDone={(text, then) => editorRef.current?.finishMindEdit(text, then)}
          />
        )}
        {state.deleteUsed && (
          <DeleteUsedDialog
            ask={state.deleteUsed}
            onDelete={(mode) => editorRef.current?.deleteSelection(mode)}
            onCancel={() => editorRef.current?.cancelDelete()}
          />
        )}

        {pasted && !locked && (
          <DiagramPasteBar
            projectId={projectId}
            text={pasted.text}
            format={pasted.format}
            onText={() => {
              editorRef.current?.insertText(pasted.text);
              setPasted(null);
            }}
            onClose={() => setPasted(null)}
          />
        )}

        {quickAt && editorRef.current && !locked && (
          <QuickInsert
            projectId={projectId}
            at={quickAt}
            onInsert={(id, icons) => {
              const editor = editorRef.current;
              editor?.insertShape(id, editor.screenToWorld(quickAt), icons);
              setQuickAt(null);
            }}
            onClose={() => setQuickAt(null)}
          />
        )}

        {command && (
          <AgentCommand
            around={command.around}
            selected={state.selection?.ids.length ?? 0}
            onAsk={askAgent}
            onClose={() => setCommand(null)}
          />
        )}

        {agentOn &&
          (agentWindow ? (
            <AgentPanel
              projectId={projectId}
              pageId={pageId}
              pageName={pageName ?? "Страница"}
              canEdit={canEdit && !readOnly}
              onCollapse={() => openAgent(false)}
            />
          ) : (
            <AgentBubble status={bubble} onOpen={() => openAgent(true)} />
          ))}

        {state.sheetHover && project && (
          <SheetPreviewCard project={project} hover={state.sheetHover} />
        )}
        {!locked &&
          !state.editing &&
          state.tool === "select" &&
          editorRef.current &&
          state.selection?.ids.length === 1 &&
          state.selection.form && (
            <BlockMiniBar
              key={state.selection.ids[0]}
              editor={editorRef.current}
              projectId={projectId}
              selection={state.selection}
            />
          )}
        {state.editing?.rich && editorRef.current && (
          <TextToolbar
            key={state.editing.id}
            editor={editorRef.current}
            sticker={
              state.editing.sticker
                ? {
                    color: state.editing.sticker,
                    members: (members.data ?? []).map((member) => ({
                      id: member.userId,
                      name: member.name,
                    })),
                  }
                : null
            }
          />
        )}

        <div aria-live="polite" className="absolute top-3 right-3 flex items-center gap-1.5">
          {readOnly && status === "synced" && <StatusPill>Только просмотр</StatusPill>}
          {/* All is well: nothing to show. Only connecting/reconnecting gets a pill. */}
          {status !== "synced" && (
            <StatusPill>
              <Spinner className="size-3" />
              {STATUS[status]}
            </StatusPill>
          )}
        </div>

        <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-[12px] border bg-card p-1 text-secondary-foreground shadow-toolbar [&_button]:rounded-lg [&_button:disabled]:text-input [&_button:disabled]:opacity-100">
          <ToggleGroup
            aria-label="Инструменты"
            spacing={0.5}
            value={[
              state.sheetType === "flow" && state.tool === "shape" && isFlowKind(state.shapeKind)
                ? `flow:${state.shapeKind}`
                : state.tool,
            ]}
            onValueChange={(value: string[]) => {
              const picked = value[0];
              if (picked?.startsWith("flow:")) {
                editorRef.current?.setTool("shape", picked.slice(5) as FlowKind);
              } else if (picked) {
                editorRef.current?.setTool(picked as Tool);
              }
            }}
          >
            {(state.sheetType === "er"
              ? ER_TOOLS
              : state.sheetType === "flow" ||
                  state.sheetType === "sequence" ||
                  state.sheetType === "mindmap"
                ? FLOW_TOOLS
                : TOOLS
            ).map(({ tool, label, shortcut, icon }) =>
              tool === "frame" ? (
                // The frame tool asks for the frame's type.
                <Popover key={tool} open={frameMenu} onOpenChange={setFrameMenu}>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <PopoverTrigger
                          render={
                            <ToggleGroupItem
                              value={tool}
                              aria-label={label}
                              className="aria-pressed:bg-primary/13 aria-pressed:text-primary hover:aria-pressed:bg-primary/13 hover:aria-pressed:text-primary"
                              disabled={locked}
                            />
                          }
                        />
                      }
                    >
                      <Icon icon={icon} />
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      {label} <Kbd>{shortcut}</Kbd>
                    </TooltipContent>
                  </Tooltip>
                  <PopoverContent side="top" sideOffset={10} className="w-auto gap-0 p-1.5">
                    <FrameTypeList
                      current={state.tool === "frame" ? state.frameType : null}
                      onPick={(type) => {
                        editorRef.current?.setTool("frame", undefined, type);
                        setFrameMenu(false);
                      }}
                    />
                  </PopoverContent>
                </Popover>
              ) : (
                <Tooltip key={tool}>
                  <TooltipTrigger
                    render={
                      <ToggleGroupItem
                        value={tool}
                        aria-label={label}
                        className="aria-pressed:bg-primary/13 aria-pressed:text-primary hover:aria-pressed:bg-primary/13 hover:aria-pressed:text-primary"
                        disabled={locked && tool !== "select"}
                      />
                    }
                  >
                    <Icon icon={icon} />
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    {label} <Kbd>{shortcut}</Kbd>
                  </TooltipContent>
                </Tooltip>
              ),
            )}
            {state.sheetType === "flow" &&
              FLOW_KINDS.map((kind) => (
                <Tooltip key={kind}>
                  <TooltipTrigger
                    render={
                      <ToggleGroupItem
                        value={`flow:${kind}`}
                        aria-label={FLOW_INFO[kind].name}
                        className="aria-pressed:bg-primary/13 aria-pressed:text-primary hover:aria-pressed:bg-primary/13 hover:aria-pressed:text-primary"
                        disabled={locked}
                      />
                    }
                  >
                    <ShapeGlyph id={kind} width={20} height={14} mono />
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    {FLOW_INFO[kind].name}
                    {FLOW_INFO[kind].key && <Kbd>{FLOW_INFO[kind].key?.toUpperCase()}</Kbd>}
                  </TooltipContent>
                </Tooltip>
              ))}
          </ToggleGroup>
          {state.sheetType === "mindmap" && (
            <>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Узел"
                      disabled={locked}
                      onClick={() => editorRef.current?.addMindChild()}
                    />
                  }
                >
                  <Icon icon={IconCirclePlus} />
                </TooltipTrigger>
                <TooltipContent side="top">
                  Узел <Kbd>Tab</Kbd>
                </TooltipContent>
              </Tooltip>
              <Popover open={structureMenu} onOpenChange={setStructureMenu}>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <PopoverTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Структура ветки"
                            disabled={locked}
                          />
                        }
                      />
                    }
                  >
                    <Icon icon={IconBinaryTree2} />
                  </TooltipTrigger>
                  <TooltipContent side="top">Структура ветки</TooltipContent>
                </Tooltip>
                <PopoverContent side="top" sideOffset={10} className="w-64 gap-0 p-1.5">
                  {MIND_LAYOUTS.map((layout) => (
                    <button
                      key={layout}
                      type="button"
                      className="flex w-full flex-col items-start rounded-md px-2.5 py-1.5 text-left hover:bg-muted"
                      onClick={() => {
                        editorRef.current?.setMindLayout(layout);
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
            </>
          )}
          {state.sheetType === "sequence" &&
            SEQUENCE_ACTIONS.map((action) => (
              <Tooltip key={action.key}>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={action.label}
                      disabled={locked}
                      onClick={() => editorRef.current && action.run(editorRef.current)}
                    />
                  }
                >
                  <Icon icon={action.icon} />
                </TooltipTrigger>
                <TooltipContent side="top">
                  {action.label} <Kbd>{action.key}</Kbd>
                </TooltipContent>
              </Tooltip>
            ))}
          {state.sheetType === "flow" && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Дорожка"
                    disabled={locked}
                    onClick={() => editorRef.current?.addFlowLane()}
                  />
                }
              >
                <Icon icon={IconLayoutRows} />
              </TooltipTrigger>
              <TooltipContent side="top">Дорожка</TooltipContent>
            </Tooltip>
          )}
          <Separator orientation="vertical" className="mx-1 h-5 data-vertical:self-center" />
          <ShapeLibraryButton
            open={libraryOpen}
            onOpenChange={setLibraryOpen}
            active={state.tool === "shape"}
            disabled={locked}
            onPick={(id) =>
              id === "rect" || id === "ellipse" || id === "triangle"
                ? editorRef.current?.setTool(id)
                : editorRef.current?.setTool("shape", id)
            }
          />
          <LastShapeButton
            kind={state.shapeKind}
            active={state.tool === "shape"}
            disabled={locked}
            onClick={() => editorRef.current?.setTool("shape", state.shapeKind)}
          />
          <Separator orientation="vertical" className="mx-1 h-5 data-vertical:self-center" />
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Отменить"
                  disabled={locked || !state.canUndo}
                  onClick={() => editorRef.current?.undo()}
                />
              }
            >
              <Icon icon={IconArrowBackUp} />
            </TooltipTrigger>
            <TooltipContent side="top">
              Отменить <Kbd>⌘Z</Kbd>
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Повторить"
                  disabled={locked || !state.canRedo}
                  onClick={() => editorRef.current?.redo()}
                />
              }
            >
              <Icon icon={IconArrowForwardUp} />
            </TooltipTrigger>
            <TooltipContent side="top">
              Повторить <Kbd>⇧⌘Z</Kbd>
            </TooltipContent>
          </Tooltip>
          <Separator orientation="vertical" className="mx-1 h-5 data-vertical:self-center" />
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Отдалить"
                  onClick={() => editorRef.current?.zoomBy(1 / ZOOM_STEP)}
                />
              }
            >
              <Icon icon={IconZoomOut} />
            </TooltipTrigger>
            <TooltipContent side="top">
              Отдалить <Kbd>⌘ + колесо</Kbd>
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  className="min-w-12 px-1.5 font-display text-[13px] font-medium tabular-nums"
                  onClick={() => editorRef.current?.resetZoom()}
                />
              }
            >
              {Math.round(state.zoom * 100)}%
            </TooltipTrigger>
            <TooltipContent side="top">Сбросить до 100%</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Приблизить"
                  onClick={() => editorRef.current?.zoomBy(ZOOM_STEP)}
                />
              }
            >
              <Icon icon={IconZoomIn} />
            </TooltipTrigger>
            <TooltipContent side="top">
              Приблизить <Kbd>⌘ + колесо</Kbd>
            </TooltipContent>
          </Tooltip>
          <Separator orientation="vertical" className="mx-1 h-5 data-vertical:self-center" />
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  aria-label="Сохранить в PNG"
                  className="pr-2.5 pl-2 text-[13px] font-normal"
                  disabled={status !== "synced"}
                  onClick={() => void savePng()}
                />
              }
            >
              <Icon icon={IconPhotoDown} data-icon="inline-start" />
              PNG
            </TooltipTrigger>
            <TooltipContent side="top">
              {state.selection ? "Сохранить выделенное в PNG" : "Сохранить страницу в PNG"}{" "}
              <Kbd>⇧⌘E</Kbd>
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
      {showProperties && (
        <ProjectStylePanel
          projectId={projectId}
          target={panelTarget(state)}
          onResetRouting={
            state.selection?.types.includes("line")
              ? () => editorRef.current?.resetConnectors()
              : undefined
          }
          onArrange={state.selection ? (op) => editorRef.current?.arrangeSelection(op) : undefined}
          frame={
            state.selection?.types.every((type) => type === "frame")
              ? {
                  type: state.selection.frameType ?? "schema",
                  onAddSteps:
                    state.selection.canAddSteps && state.selection.ids.length === 1
                      ? () =>
                          state.selection &&
                          editorRef.current?.addSteps(state.selection.ids[0] as string)
                      : undefined,
                  onAddStamp:
                    state.selection.canAddStamp && state.selection.ids.length === 1
                      ? () =>
                          state.selection &&
                          editorRef.current?.addStamp(state.selection.ids[0] as string)
                      : undefined,
                  onLayoutTables: state.selection.canLayoutTables
                    ? () => editorRef.current?.layoutTables()
                    : undefined,
                  onAddLanes:
                    state.selection.ids.length === 1
                      ? () => editorRef.current?.addLanes()
                      : undefined,
                  onAddZone:
                    state.selection.ids.length === 1
                      ? () => editorRef.current?.addZone()
                      : undefined,
                  onAddLegend:
                    state.selection.canAddLegend && state.selection.ids.length === 1
                      ? () =>
                          state.selection &&
                          editorRef.current?.addLegend(state.selection.ids[0] as string)
                      : undefined,
                  clip: state.selection.clip,
                  onClip: (clip) => editorRef.current?.setClip(clip),
                  cover: coverControl,
                }
              : undefined
          }
          onConvertToFrame={
            state.selection?.types.every((type) => type === "rect")
              ? () => editorRef.current?.convertToFrames()
              : undefined
          }
          icons={
            state.selection?.types.some((type) => type !== "line" && type !== "frame")
              ? {
                  scope: state.selection.ids.join(" "),
                  ids: state.selection.icons,
                  onChange: (ids) => editorRef.current?.setIcons(ids),
                  looks: state.selection.iconLooks,
                  uses: state.selection.iconUses,
                  iconSize: state.selection.style.iconSize,
                  block: { style: state.selection.style, text: state.selection.text },
                  onLook: (id, look, everywhere) =>
                    editorRef.current?.setIconLook(id, look, everywhere),
                  onSize: (iconSize) => changeStyle({ iconSize }),
                  onReplace: (from, to) => editorRef.current?.replaceIcon(from, to),
                }
              : undefined
          }
          title={
            state.selection && state.selection.ids.length > 1
              ? `Выбрано: ${state.selection.ids.length}`
              : state.selection?.form && state.selection.types[0] === "shape"
                ? shapeInfo(state.selection.form).name
                : undefined
          }
          caption={
            state.selection && state.selection.ids.length > 1
              ? selectionCaption(state.selection.kinds)
              : state.selection?.note
                ? stickerCaption(state.selection.note, me?.id ?? null)
                : state.selection?.lanes
                  ? state.selection.lanes.settings.items
                      .map((lane, i) => lane.title || `Дорожка ${i + 1}`)
                      .join(" · ")
                  : state.selection?.legend
                    ? state.selection.legend.settings.rows
                      ? "Условные обозначения"
                      : "Условные обозначения · авто"
                    : state.selection?.text
          }
          meta={
            state.selection?.meta
              ? {
                  ...state.selection.meta,
                  members: (members.data ?? []).map((member) => ({
                    id: member.userId,
                    name: member.name,
                  })),
                  onChange: (patch) => editorRef.current?.setBlockMeta(patch),
                  onAddCallout:
                    state.selection.ids.length === 1
                      ? () =>
                          state.selection &&
                          editorRef.current?.addCallout(state.selection.ids[0] as string)
                      : undefined,
                }
              : undefined
          }
          bundle={
            state.selection?.bundle && state.selection.ids.length === 1
              ? {
                  ...state.selection.bundle,
                  onChange: (patch) => editorRef.current?.setBundle(patch),
                }
              : undefined
          }
          refBlock={
            state.selection?.isRef && state.selection.ids.length === 1
              ? {
                  block: state.selection.ref,
                  onShow: (id) => {
                    editorRef.current?.selectIds([id]);
                    editorRef.current?.reveal([id]);
                  },
                  onUnlink: () => editorRef.current?.unlinkRef(),
                }
              : undefined
          }
          sheetLink={
            state.selection?.sheetLink && state.selection.ids.length === 1
              ? {
                  ...state.selection.sheetLink,
                  line: state.selection.types[0] === "line",
                  onChange: (link) => editorRef.current?.setSheetLink(link),
                }
              : undefined
          }
          flowStep={
            state.selection?.flowStep && state.selection.ids.length === 1
              ? {
                  ...state.selection.flowStep,
                  onKind: (kind) => editorRef.current?.setFlowKind(kind),
                  onLane: (index) => editorRef.current?.moveToLane(index),
                }
              : undefined
          }
          mindmap={
            state.selection?.mindmap && state.selection.ids.length === 1
              ? {
                  ...state.selection.mindmap,
                  textOpen: mindText,
                  onText: setMindText,
                  onLayout: (layout) => editorRef.current?.setMindLayout(layout),
                  onNode: (item, patch) => editorRef.current?.setMindNode(item, patch),
                  onAddChild: () => editorRef.current?.addMindChild(),
                  onMove: (by) => editorRef.current?.moveMind(by),
                  onOutdent: () => editorRef.current?.outdentMind(),
                  onRemove: () => editorRef.current?.removeMind(),
                }
              : undefined
          }
          sequence={
            state.selection?.sequence && state.selection.ids.length === 1
              ? {
                  ...state.selection.sequence,
                  textOpen: sequenceText,
                  onText: setSequenceText,
                  onPick: (pick) => editorRef.current?.selectSeq(pick),
                  onAddParticipant: () => editorRef.current?.addParticipant(),
                  onAddMessage: () => editorRef.current?.addSeqMessage(),
                  onAddNote: () => editorRef.current?.addSeqNote(),
                  onAddDivider: () => editorRef.current?.addSeqDivider(),
                  onWrap: (op) => editorRef.current?.wrapSeq(op),
                  onAddElse: () => editorRef.current?.addSeqElse(),
                  onItem: (id, patch) => editorRef.current?.setSeqItem(id, patch),
                  onParticipant: (id, patch) => editorRef.current?.setParticipant(id, patch),
                  onMove: (id, by) => editorRef.current?.moveSeq(id, by),
                  onRemove: (id) => editorRef.current?.removeSeq(id),
                  onNumbered: (numbered) => editorRef.current?.setSeqNumbered(numbered),
                  onShowBlock: (id) => {
                    editorRef.current?.selectIds([id]);
                    editorRef.current?.reveal([id]);
                  },
                }
              : undefined
          }
          table={
            state.selection?.table && state.selection.ids.length === 1
              ? {
                  ...state.selection.table,
                  id: state.selection.ids[0] as string,
                  onChange: (patch) => editorRef.current?.setTable(patch),
                  onColumn: (id, patch) => editorRef.current?.setColumn(id, patch),
                  onAddColumn: () => editorRef.current?.addColumn(),
                  onRemoveColumn: (id) => editorRef.current?.removeColumn(id),
                  onMoveColumn: (id, by) => editorRef.current?.moveColumn(id, by),
                  onSelectRelation: (column) => editorRef.current?.selectRelation(column),
                  onShowTable: (id) => {
                    editorRef.current?.selectIds([id]);
                    editorRef.current?.reveal([id]);
                  },
                  onLayout: state.selection.canLayoutTables
                    ? () => editorRef.current?.layoutTables()
                    : undefined,
                }
              : undefined
          }
          lanes={
            state.selection?.lanes && state.selection.ids.length === 1
              ? {
                  ...state.selection.lanes,
                  onVertical: (vertical) => editorRef.current?.setLanesVertical(vertical),
                  onSelect: (index) => editorRef.current?.selectLane(index),
                  onChange: (index, patch) => editorRef.current?.setLane(index, patch),
                  onMove: (index, by) => editorRef.current?.moveLaneBy(index, by),
                  onRemove: (index) => editorRef.current?.removeLane(index),
                  onAdd: () => editorRef.current?.addLane(),
                }
              : undefined
          }
          zone={
            state.selection?.zone && state.selection.ids.length === 1
              ? {
                  ...state.selection.zone,
                  name: state.selection.text,
                  onChange: (patch) => editorRef.current?.setZone(patch),
                  onShow: (ids) => {
                    editorRef.current?.selectIds(ids);
                    editorRef.current?.reveal(ids);
                  },
                }
              : undefined
          }
          callout={
            state.selection?.callout && state.selection.ids.length === 1
              ? {
                  ...state.selection.callout,
                  onChange: (patch) => editorRef.current?.setCallout(patch),
                  onShowTarget: (id) => {
                    editorRef.current?.selectIds([id]);
                    editorRef.current?.reveal([id]);
                  },
                }
              : undefined
          }
          port={
            state.selection?.port
              ? {
                  port: state.selection.port,
                  onChange: (patch) => editorRef.current?.setPort(patch),
                  onDelete: () => editorRef.current?.deletePort(),
                }
              : undefined
          }
          stepField={
            state.selection?.step && state.selection.ids.length === 1
              ? {
                  ...state.selection.step,
                  onChange: (step) => editorRef.current?.setStep(step),
                }
              : undefined
          }
          stepsList={
            state.selection?.stepRows && state.selection.ids.length === 1
              ? {
                  rows: state.selection.stepRows,
                  onChange: (step, text) => editorRef.current?.setStepText(step, text),
                }
              : undefined
          }
          stamp={
            state.selection?.stamp && state.selection.ids.length === 1
              ? {
                  ...state.selection.stamp,
                  onChange: (patch) => editorRef.current?.setStamp(patch),
                }
              : undefined
          }
          legend={
            state.selection?.legend && state.selection.ids.length === 1
              ? {
                  ...state.selection.legend,
                  onChange: (patch) => editorRef.current?.setLegend(patch),
                }
              : undefined
          }
          sticker={
            state.selection?.note && state.selection.types.every((type) => type === "sticker")
              ? {
                  note: state.selection.note,
                  attachedTo: state.selection.attachedTo,
                  onChange: (patch) => editorRef.current?.setStickerNote(patch),
                  onShowTarget: (id) => {
                    editorRef.current?.selectIds([id]);
                    editorRef.current?.reveal([id]);
                  },
                }
              : undefined
          }
          paragraph={state.editing?.rich ? paragraph : null}
          form={
            state.selection?.form && state.selection.ids.length === 1
              ? {
                  value: state.selection.form,
                  onChange: (id) => editorRef.current?.setShape(id),
                }
              : undefined
          }
          onGroup={
            state.selection && state.selection.units > 1
              ? () => editorRef.current?.groupSelection()
              : undefined
          }
          group={
            state.selection?.group
              ? {
                  name: state.selection.group.name,
                  count: state.selection.group.count,
                  onRename: (name) =>
                    state.selection?.group &&
                    editorRef.current?.renameGroup(state.selection.group.id, name),
                  onUngroup: () => editorRef.current?.ungroupSelection(),
                }
              : undefined
          }
          layout={
            state.selection && state.selection.shapes > 1
              ? {
                  onAlign: (op) => editorRef.current?.alignSelection(op),
                  onDistribute:
                    state.selection.shapes > 2
                      ? (axis) => editorRef.current?.distributeSelection(axis)
                      : undefined,
                }
              : undefined
          }
          bent={state.selection?.bent}
          style={state.selection?.style ?? defaultStyle}
          disabled={locked}
          onChange={changeStyle}
        />
      )}
    </div>
  );
}

// Sections the panel shows: the selection's type; for mixed shapes the shape
// sections (no arrows); with lines and shapes together everything, like the
// defaults; with nothing selected, the active drawing tool's.
// «Заметка · Вы, 10:12».
function stickerCaption(note: StickerNote, me: string | null): string {
  if (note.agent) return "Заметка агента";
  const who = note.author ? (note.author.id === me ? "Вы" : note.author.name) : "";
  return ["Заметка", [who, noteWhen(note.at, Date.now())].filter(Boolean).join(", ")]
    .filter(Boolean)
    .join(" · ");
}

function panelTarget({ selection, tool }: EditorState): StyleTarget {
  if (selection) {
    const [only, ...rest] = selection.types;
    if (only && rest.length === 0) {
      return only;
    }
    return selection.types.includes("line") ? "any" : "rect";
  }
  return tool === "select" ? "any" : tool;
}

// A linked sheet's thumbnail by its tag (sheet-links.ts): its name, page and
// «Перейти · ⌘ клик».
function SheetPreviewCard({
  project,
  hover,
}: {
  project: Project;
  hover: { pageId: string; frameId: string; x: number; y: number };
}) {
  const frames = projectFrames(project);
  const frame = frames.find((thumb) => thumb.frameId === hover.frameId);
  if (!frame) return null;
  return (
    <div
      className="pointer-events-none absolute z-20 flex w-56 items-center gap-2.5 rounded-md border bg-card p-2 shadow-float"
      style={{ left: hover.x + 30, top: hover.y + 8 }}
    >
      <ProjectPreview
        thumbs={{ kind: "frames", frames: [frame], cover: 0, pageCount: 1 }}
        size="recent"
      />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate font-semibold text-xs">{frame.name}</span>
        <span className="truncate text-[10.5px] text-muted-foreground">{frame.pageName}</span>
        <span className="text-[10.5px] text-primary">Перейти · ⌘ клик</span>
      </div>
    </div>
  );
}
