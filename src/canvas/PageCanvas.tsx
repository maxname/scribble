import { IconLock } from "@tabler/icons-react";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "react-oidc-context";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { AgentBubble, type BubbleStatus } from "@/agent/AgentBubble";
import { AgentCommand } from "@/agent/AgentCommand";
import { AgentPanel } from "@/agent/AgentPanel";
import { agentWork, partialEdits } from "@/agent/activity";
import { canRollBack, pendingAsk, registerApplier, useAgent } from "@/agent/agent-store";
import { type AgentEdit, writeEdits } from "@/agent/edits";
import { CHANGES, plural } from "@/agent/Proposal";
import { useAgentBackground } from "@/agent/useAgentBackground";
import { parseWork, stepStates } from "@/agent/work";
import { useApi } from "@/api/ApiProvider";
import {
  useAgentStatus,
  useDeleteComponent,
  useMembers,
  usePage,
  usePresets,
  useProject,
  useProjectBlocks,
  useRenameComponent,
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
import { ContextMenu, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DiagramImportDialog } from "@/diagram/DiagramImportDialog";
import { DiagramPasteBar } from "@/diagram/DiagramPasteBar";
import type { DiagramFormat } from "@/diagram/detect";
import { ProjectPreview } from "@/home/ProjectPreview";
import { coverFrameId, projectFrames } from "@/home/thumbnails";
import { download } from "@/lib/download";
import { toastError } from "@/lib/notify";
import { userColor } from "@/lib/user-color";
import { ExportDialog } from "@/project/ExportDialog";
import { useOutline } from "@/project/outline-store";
import { PROPERTIES_WIDTH } from "@/project/workspace-layout";
import { useActivePage } from "./active-page";
import {
  BlockMiniBar,
  BundleLinkMiniBar,
  FrameMiniBar,
  LinesMiniBar,
  SelectionMiniBar,
} from "./BlockMiniBar";
import { BundleGrip } from "./BundleGrip";
import { bundleHeading } from "./bundle";
import { CanvasMenu } from "./CanvasMenu";
import { CanvasStatus } from "./CanvasStatus";
import { CanvasToolbar } from "./CanvasToolbar";
import { canvasPrefsOf, useCanvasPrefs } from "./canvas-prefs";
import { containerHeading } from "./container";
import { DeleteUsedDialog } from "./DeleteUsedDialog";
import { DiagramCrumbs, DiagramEditButton } from "./DiagramOverlay";
import { DIAGRAM_INFO } from "./diagram";
import { ErOverlay } from "./ErOverlay";
// Type-only: the editor (and Pixi.js) load lazily in their own chunk.
import type { CanvasEditor, CursorUser, EditorState, Selection, SheetState, Tool } from "./editor";
import { erRelationName } from "./er-diagram";
import { toErDdl } from "./er-text";
import { pngFileName } from "./export-name";
import { useExportPrefs } from "./export-prefs";
import type { SheetPanel } from "./FramePanel";
import { ASSET_DRAG_TYPE } from "./IconLibrary";
import { loadIconStyle } from "./icon-style";
import { sheetPartRow } from "./layers";
import { legendCaption } from "./legend";
import { MindEditInput } from "./MindEditInput";
import { PagePanel } from "./PagePanel";
import { ProjectStylePanel } from "./ProjectStylePanel";
import { INSERT_DRAG_TYPE, itemFromKey, type PaletteTab } from "./palette";
import { SequenceOverlay } from "./SequenceOverlay";
import { SequenceText } from "./SequenceText";
import { SmartBlockList } from "./SmartBlockList";
import { type StyleTarget, selectionCaption } from "./StylePanel";
import { shapeInfo } from "./shapes";
import { stampCaption } from "./stamp";
import { noteWhen, type StickerNote } from "./sticker";
import { type NodeStyle, parseStyleObject } from "./style";
import { useDefaultStyle } from "./style-defaults";
import { TextToolbar } from "./TextToolbar";
import { useParagraphState } from "./text-editing";
import { useEditMaster, useProjectComponents, useSaveComponent } from "./use-components";
import { useInsert } from "./use-insert";

// How far the agent's bubble moves up when the toolbar reaches its corner:
// the bubble (bottom-4) then clears the toolbar (bottom-4, 42 px high).
const BUBBLE_RAISED = 50;

// The page's infinite canvas: opens the page document with the user's
// permissions and mounts the Pixi editor on it. `canEdit` (the project role)
// decides up front whether the properties panel is shown, so viewers don't see
// it flash while the connection authenticates. `properties`: where the
// workspace puts the properties panel (workspace-layout.ts): beside the
// canvas, floating over its right edge, or nowhere (folded).
export function PageCanvas({
  projectId,
  pageId,
  canEdit,
  properties,
}: {
  projectId: string;
  pageId: string;
  canEdit: boolean;
  properties: "docked" | "overlay" | null;
}) {
  // `readOnly` covers a page saved by a newer scribble (`newer`) too.
  const { doc, status, readOnly, newer, awareness, save } = useCollabDoc(
    `page:${pageId}`,
    COLLAB_URL,
  );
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
        // With their places: the sheets are numbered in reading order.
        frames: (page.preview?.frames ?? []).map(({ id, name, x, y, width, height }) => ({
          id,
          name,
          x,
          y,
          width,
          height,
        })),
      })),
    }),
    [project, pageId],
  );
  const projectInfoRef = useRef(projectInfo);
  projectInfoRef.current = projectInfo;
  useEffect(() => {
    editorRef.current?.setProjectInfo(projectInfo);
  }, [projectInfo]);
  // The project's block index (the server's, per page): participants
  // standing for blocks of other pages show those blocks' names and icons.
  const projectBlocks = useProjectBlocks(projectId).data;
  const projectBlocksRef = useRef(projectBlocks);
  projectBlocksRef.current = projectBlocks;
  useEffect(() => {
    editorRef.current?.setProjectBlocks(projectBlocks);
  }, [projectBlocks]);
  const presetsRef = useRef(presets);
  presetsRef.current = presets;
  useEffect(() => {
    editorRef.current?.setPresets(presets);
  }, [presets]);
  // The project's components: instances show their masters (components.ts),
  // read again on focus and every 30 s while the page is open.
  const components = useProjectComponents(projectId, { live: true });
  const componentsRef = useRef(components.index);
  componentsRef.current = components.index;
  useEffect(() => {
    editorRef.current?.setComponents(components.index);
  }, [components.index]);
  const saveComponent = useSaveComponent(projectId);
  const renameComponent = useRenameComponent(projectId);
  const deleteComponent = useDeleteComponent(projectId);
  const editMaster = useEditMaster(projectId, () => componentsRef.current);
  const editMasterRef = useRef(editMaster);
  editMasterRef.current = editMaster;
  const saveSelectedComponent = () => {
    const editor = editorRef.current;
    const block = editor?.componentSource();
    if (editor && block) {
      void saveComponent(block, (component) => editor.makeInstance(block.id, component));
    }
  };
  const setCover = useSetProjectCover(projectId);
  const api = useApi();
  const uploadAssets = useUploadAssets(projectId);
  const dark = useTheme().resolvedTheme === "dark";
  const agentWindow = useOutline((state) => state.agent.open);
  const agentHintSeen = useOutline((state) => state.agentHintSeen);
  const agentOn = useAgentStatus().data?.enabled === true;
  const agentOnRef = useRef(agentOn);
  agentOnRef.current = agentOn;
  // Editing waits for authentication: until then we don't know whether the
  // connection is read-only, and the server would drop a viewer's edits anyway.
  const locked = readOnly || status !== "synced";
  // The editor's Pixi app is up (it takes edits from then on).
  const [mounted, setMounted] = useState(false);

  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<CanvasEditor | null>(null);
  const [defaultStyle, updateDefaultStyle] = useDefaultStyle();
  const userIdRef = useRef<string | undefined>(undefined);
  userIdRef.current = useAuth().user?.profile.sub;
  // The «+ Вставить» palette: the section it is open on (null: closed).
  const [palette, setPalette] = useState<PaletteTab | null>(null);
  // «Экспорт» → «Проект целиком…», and the diagram import («Из текста»).
  const [projectExport, setProjectExport] = useState(false);
  const [diagramImport, setDiagramImport] = useState(false);
  // The agent's ⌘K bar (canvas px: under the selection).
  const [command, setCommand] = useState<{
    around: { x: number; y: number; width: number; height: number } | null;
  } | null>(null);
  // Diagram code pasted on the canvas (the offer to put it in as a diagram).
  const [pasted, setPasted] = useState<{ text: string; format: DiagramFormat } | null>(null);
  // The paragraphs under the caret while a block's text is edited.
  const paragraph = useParagraphState((state) => state.paragraph);
  // ⇧⌘E: the selection (a single frame: its content) or the page as a PNG at
  // once, at the scale last picked for pictures (the export dialog's),
  // remembered in this browser.
  const savePng = async () => {
    try {
      const frame = editorRef.current?.soleFrame();
      const scale = useExportPrefs.getState().scale;
      const blob = await editorRef.current?.exportPng(undefined, false, scale);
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
  // The DDL beside a selected data model, and what the limits left out of
  // the last text read into it.
  const [erText, setErText] = useState(false);
  const [erNotice, setErNotice] = useState<string | null>(null);
  // The outline beside a selected mind map.
  const [mindText, setMindText] = useState(false);
  const [state, setState] = useState<EditorState>({
    tool: "select",
    shapeKind: "database",
    sheetHover: null,
    diagram: null,
    deleteUsed: null,
    mindEdit: null,
    selection: null,
    zoom: 1,
    editing: null,
    canUndo: false,
    canRedo: false,
    frames: [],
  });
  // A smart block's list of types under it (SmartBlockList) stands in for
  // the text toolbar and its hint while it shows, as in the design's 3.2.
  const smartListShown =
    !!state.editing?.smart &&
    (editorRef.current?.smartChoicesFor(state.editing.smart.text).length ?? 0) > 0;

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
        onInsertPalette: (tab) => setPalette(tab),
        iconifyIcon: (id) => iconifyRef.current(id),
        onCommand: () => {
          if (!agentOnRef.current || !editor) return;
          setCommand({ around: editor.selectionScreenBox() });
        },
        onDiagramPaste: (text, format) => setPasted({ text, format }),
        // Opens where this page was left.
        camera: useOutline.getState().views[pageId],
        onCamera: (camera) => useOutline.getState().setView(pageId, camera),
        canvas: canvasPrefsOf(useCanvasPrefs.getState()),
        onComponentEdit: (id, patch) => editMasterRef.current(id, patch),
      });
      editorRef.current = editor;
      editor.setPresets(presetsRef.current);
      editor.setComponents(componentsRef.current);
      editor.setProjectInfo(projectInfoRef.current);
      editor.setProjectBlocks(projectBlocksRef.current);
      editor.setAwareness(presence.current.awareness, presence.current.cursorUser);
      useActivePage.getState().set({ pageId, doc, editor });
      void editor.mount().then(() => {
        if (!cancelled) setMounted(true);
      });
    });
    return () => {
      cancelled = true;
      setMounted(false);
      editor?.destroy();
      editorRef.current = null;
      if (useActivePage.getState().editor === editor) {
        useActivePage.getState().set({
          pageId: null,
          doc: null,
          editor: null,
          selectedIds: [],
          sheetPart: null,
          diagram: null,
        });
      }
    };
  }, [doc, pageId, projectId]);

  useEffect(() => {
    editorRef.current?.setAwareness(awareness, cursorUser);
  }, [awareness, cursorUser]);

  // Opened from a project card on a frame (?frame=<id>): once the page is in,
  // fit that frame to the view and drop the parameter. Opened from a
  // participant standing for one of its blocks («Показать на схеме» on
  // another page, ?block=<id>): select that block and bring it into view.
  const [searchParams, setSearchParams] = useSearchParams();
  const focusBlock = searchParams.get("block");
  const focusFrame = searchParams.get("frame") ?? focusBlock;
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
      if (focusFrame === focusBlock) {
        editor.selectIds([focusFrame]);
        editor.reveal([focusFrame]);
      } else {
        editor.focus([focusFrame]);
      }
      setSearchParams(
        (params) => {
          params.delete("frame");
          params.delete("block");
          return params;
        },
        { replace: true },
      );
    }, 50);
    return () => window.clearInterval(timer);
  }, [focusFrame, focusBlock, status, setSearchParams]);

  // The agent writes its edits into this page as they come (editors); edits
  // that waited for it (it was left meanwhile) come in when it registers.
  const conversation = useAgent((agent) => agent.conversations[pageId]);
  const activeEditor = useActivePage((page) => page.editor);
  // The editor's document (what the agent wrote in the background is
  // brought into it before the canvas takes over).
  const activeDoc = useActivePage((page) => page.doc);
  // Right after a page switch the previous page's editor is still active.
  const ownEditor = useActivePage((page) => page.pageId === pageId);
  const agentBackground = useAgentBackground();
  // Only once the editor is mounted and the page synced: it refuses writes
  // before, and edits that waited are written as soon as it registers.
  useEffect(() => {
    if (!activeDoc || !activeEditor || !ownEditor || !canEdit || locked || !mounted) return;
    return registerApplier(pageId, {
      doc: activeDoc,
      write: (edits, ids, first, newStep) =>
        activeEditor.applyAgentEdits(
          (target) => writeEdits(target, edits, ids, initial.current.defaultStyle, first),
          newStep,
        ),
      rollback: (records) => activeEditor.rollbackAgentEdits(records),
      show: (ids) => activeEditor.showAgentEdits(ids),
    });
  }, [activeDoc, activeEditor, ownEditor, pageId, canEdit, locked, mounted]);
  // While it works and while it waits for an answer, the agent is shown at
  // work (to me and to others) and its area is closed to others' edits.
  const lastAnswer = conversation?.at(-1);
  const asking = useMemo(() => pendingAsk(conversation), [conversation]);
  const drafting =
    canEdit && !readOnly && lastAnswer?.role === "assistant" && lastAnswer.streaming
      ? lastAnswer.text
      : null;
  const askedEdits = canEdit && !readOnly ? asking?.message.proposal?.edits : undefined;
  // The edits so far by their content: the page is read and the work
  // measured again when an edit arrives, not on every streamed word.
  const editsJson =
    drafting !== null || asking
      ? JSON.stringify(drafting !== null ? partialEdits(drafting) : (askedEdits ?? []))
      : null;
  const proposalIds = drafting !== null ? lastAnswer?.proposal?.ids : asking?.message.proposal?.ids;
  const idsJson = proposalIds ? JSON.stringify(proposalIds) : null;
  const work = useMemo(() => {
    if (!doc || editsJson === null) return null;
    return agentWork(
      readNodes(doc),
      JSON.parse(editsJson) as AgentEdit[],
      idsJson ? (JSON.parse(idsJson) as Record<string, string>) : undefined,
    );
  }, [doc, editsJson, idsJson]);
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

  // The selection, for the sidebar's page outline; the diagram being edited
  // and what is picked in it, whose structure it shows.
  const selectedIds = state.selection?.ids;
  const pickedPart = state.selection?.sheet?.part;
  const sheetPart =
    pickedPart && selectedIds?.[0] ? sheetPartRow(selectedIds[0], pickedPart) : null;
  useEffect(() => {
    useActivePage.getState().set({ selectedIds: selectedIds ?? [], sheetPart });
  }, [selectedIds, sheetPart]);
  const editedDiagram = state.diagram?.id ?? null;
  const pickedInDiagram = editedDiagram
    ? (state.selection?.sequence?.item?.id ??
      state.selection?.sequence?.participant?.id ??
      state.selection?.mindmap?.picked?.node.id ??
      state.selection?.er?.picked?.relation ??
      state.selection?.er?.picked?.table ??
      null)
    : null;
  // The selected data model as SQL, written only while its card is open.
  const erSettings = state.selection?.er?.settings ?? null;
  const erDdl = useMemo(
    () => (erText && erSettings ? toErDdl(erSettings) : null),
    [erText, erSettings],
  );
  useEffect(() => {
    useActivePage.getState().set({
      diagram: editedDiagram ? { id: editedDiagram, picked: pickedInDiagram } : null,
    });
  }, [editedDiagram, pickedInDiagram]);
  const heading = state.selection
    ? (diagramHeading(state.selection) ??
      sheetPartHeading(state.selection.sheet) ??
      bundleHeading(state.selection.bundle))
    : null;

  useEffect(() => {
    editorRef.current?.setReadOnly(locked);
  }, [locked]);

  // Whether this page takes edits now, for imports onto it.
  useEffect(() => {
    if (activeEditor && activeEditor === editorRef.current) {
      useActivePage.getState().set({ access: readOnly ? "view" : locked ? "offline" : "edit" });
    }
  }, [activeEditor, locked, readOnly]);

  useEffect(() => {
    editorRef.current?.setDark(dark);
  }, [dark]);

  useEffect(() => {
    editorRef.current?.setDefaultStyle(defaultStyle);
  }, [defaultStyle]);

  // The canvas as the user likes it (the page panel's «Холст»).
  const background = useCanvasPrefs((prefs) => prefs.background);
  const snapToGrid = useCanvasPrefs((prefs) => prefs.snap);
  const guides = useCanvasPrefs((prefs) => prefs.guides);
  useEffect(() => {
    editorRef.current?.setCanvasPrefs({ background, snap: snapToGrid, guides });
  }, [background, snapToGrid, guides]);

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

  // What the «+ Вставить» palette puts in, and its recent inserts.
  const inserting = useInsert({
    projectId,
    editor: () => editorRef.current,
    onAgent: () => openAgent(true),
    onImport: () => setDiagramImport(true),
  });
  const iconifyRef = useRef(inserting.iconify);
  iconifyRef.current = inserting.iconify;

  // The properties panel (editors); the agent floats over the canvas. With
  // nothing selected it is the page's, unless a shape tool is on (then the
  // style new shapes get).
  const showProperties = canEdit && !readOnly && properties !== null;
  // The container tool shows what the next container drawn gets.
  const pagePanel = !state.selection && !SHAPE_TOOLS.has(state.tool) && state.tool !== "container";
  const overlay = showProperties && properties === "overlay";
  // The toolbar reaches the bottom-right corner (the agent's bubble moves up).
  const [cornerTaken, setCornerTaken] = useState(false);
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
    // A text's look is its own (text-element.ts): new blocks keep theirs.
    if (!state.selection?.types.includes("text")) updateDefaultStyle(patch);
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
    <div className="relative flex h-full">
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <ContextMenu disabled={locked}>
          <ContextMenuTrigger
            render={
              <div
                ref={hostRef}
                role="application"
                aria-label="Холст страницы"
                // The desk sheets lie on, light or dark with the theme
                // (surface.ts; the editor paints it with its dot grid).
                className="document-surface absolute inset-0 bg-desk"
                // Images dragged from the library (sidebar) onto a shape, what
                // the «+ Вставить» palette has dragged onto the canvas.
                onDragOver={(event) => {
                  const types = event.dataTransfer.types;
                  if (
                    !locked &&
                    (types.includes(ASSET_DRAG_TYPE) || types.includes(INSERT_DRAG_TYPE))
                  ) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "copy";
                  }
                }}
                onDrop={(event) => {
                  // From the palette: put in where it was dropped.
                  const key = event.dataTransfer.getData(INSERT_DRAG_TYPE);
                  const editor = editorRef.current;
                  if (key && editor && !locked) {
                    event.preventDefault();
                    const item = itemFromKey(key, inserting.assets, components.palette);
                    if (item) inserting.insert(item, editor.worldAt(event.clientX, event.clientY));
                    setPalette(null);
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
            onWrap={() => editorRef.current?.wrapInContainer()}
            onDuplicate={() => editorRef.current?.duplicateSelection()}
            onArrange={(op) => editorRef.current?.arrangeSelection(op)}
            onDelete={() => editorRef.current?.deleteSelection()}
            onAddZone={() => editorRef.current?.addZone()}
            onAddLanes={() => editorRef.current?.addLanes()}
            onDuplicateAsRef={() => editorRef.current?.duplicateAsRef()}
            onSaveComponent={saveSelectedComponent}
            onSavePng={() => void savePng()}
            onBundle={{
              gather: (patch) => editorRef.current?.gatherSelection(patch),
              change: (patch) => editorRef.current?.setBundle(patch),
              dissolve: () => editorRef.current?.dissolveBundle(),
              takeOut: () => editorRef.current?.takeOutOfBundle(),
              select: () => editorRef.current?.selectBundle(),
            }}
          />
        </ContextMenu>

        {state.diagram && !locked && (
          <DiagramCrumbs
            kind={state.diagram.kind}
            frame={state.diagram.frame}
            peers={state.diagram.peers}
            onExit={() => editorRef.current?.exitDiagram()}
          />
        )}
        {sequenceText && state.selection?.sequence && state.selection.ids.length === 1 && (
          <SequenceText
            key={state.selection.ids[0]}
            below={state.diagram !== null}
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
            below={state.diagram !== null}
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
        {erDdl && state.selection?.er && state.selection.ids.length === 1 && (
          <SequenceText
            key={`er:${state.selection.ids[0]}`}
            below={state.diagram !== null}
            title="Модель данных · DDL"
            format="ddl"
            text={erDdl.text}
            lines={erDdl.lines}
            picked={
              state.selection.er.picked?.relation ??
              state.selection.er.picked?.column ??
              state.selection.er.picked?.table ??
              null
            }
            notice={erNotice}
            readOnly={locked}
            onChange={(text) => {
              const read = editorRef.current?.setErText(text);
              setErNotice(read?.notice ?? null);
              return read?.errors ?? [];
            }}
            onPick={(id) => editorRef.current?.selectErText(id)}
            onClose={() => {
              setErText(false);
              setErNotice(null);
            }}
          />
        )}
        {state.mindEdit && (
          <MindEditInput
            key={state.mindEdit.item}
            edit={state.mindEdit}
            onType={(text) => editorRef.current?.typeMindEdit(text)}
            onDone={(text, then) => editorRef.current?.finishMindEdit(text, then)}
          />
        )}
        {state.seqEdit && state.diagram?.kind === "sequence" && editorRef.current && !locked && (
          <SequenceOverlay
            editor={editorRef.current}
            edit={state.seqEdit}
            sequence={state.selection?.sequence ?? null}
            projectId={projectId}
            textOpen={sequenceText}
            onOpenText={() => setSequenceText(true)}
          />
        )}
        {state.diagram?.kind === "datamodel" &&
          state.selection?.er &&
          editorRef.current &&
          !locked && <ErOverlay editor={editorRef.current} er={state.selection.er} />}
        {state.selection?.bundle?.kind === "bundle" && !locked && editorRef.current && (
          <BundleGrip key={state.selection.bundle.block} editor={editorRef.current} />
        )}
        {inserting.uploadInput}
        {project && (
          <ExportDialog
            project={project}
            pageId={pageId}
            open={projectExport}
            onOpenChange={setProjectExport}
          />
        )}
        {canEdit && (
          <DiagramImportDialog
            projectId={projectId}
            open={diagramImport}
            onOpenChange={setDiagramImport}
          />
        )}
        {state.deleteUsed && (
          <DeleteUsedDialog
            ask={state.deleteUsed}
            onDelete={(mode) => editorRef.current?.deleteSelection(mode)}
            onCancel={() => editorRef.current?.cancelDelete()}
            onShow={(id) => editorRef.current?.showReferrer(id)}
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

        {state.editing?.smart && editorRef.current && (
          <SmartBlockList
            key={`smart:${state.editing.id}`}
            editor={editorRef.current}
            projectId={projectId}
            text={state.editing.smart.text}
            active={state.editing.smart.active}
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

        {state.sheetHover && project && (
          <SheetPreviewCard project={project} hover={state.sheetHover} />
        )}
        {!locked &&
          !state.editing &&
          state.tool === "select" &&
          editorRef.current &&
          state.selection?.ids.length === 1 &&
          state.selection.form &&
          // A picked port shows only its ring and panel, as in the design's 5.5.
          !state.selection.port && (
            <BlockMiniBar
              key={state.selection.ids[0]}
              editor={editorRef.current}
              projectId={projectId}
              selection={state.selection}
              onSaveComponent={saveSelectedComponent}
            />
          )}
        {/* A frame's «PNG» (⇧⌘E for it): viewers too, as export is
            everyone's; not while its stamp or legend is picked alone. */}
        {!state.editing &&
          !state.diagram &&
          state.tool === "select" &&
          editorRef.current &&
          state.selection?.ids.length === 1 &&
          state.selection.types[0] === "frame" &&
          !state.selection.group &&
          !state.selection.sheet?.part && (
            <FrameMiniBar
              key={state.selection.ids[0]}
              editor={editorRef.current}
              frame={state.selection.ids[0] as string}
              onSavePng={() => void savePng()}
            />
          )}
        {!locked &&
          !state.editing &&
          !state.diagram &&
          state.tool === "select" &&
          editorRef.current &&
          state.selection &&
          state.selection.shapes >= 2 && (
            <SelectionMiniBar
              key={state.selection.ids.join()}
              editor={editorRef.current}
              selection={state.selection}
            />
          )}
        {!locked &&
          !state.editing &&
          !state.diagram &&
          state.tool === "select" &&
          editorRef.current &&
          state.selection?.bundle?.kind === "lines" &&
          state.selection.bundle.lines >= 2 && (
            <LinesMiniBar
              key={state.selection.ids.join()}
              editor={editorRef.current}
              bundle={state.selection.bundle}
              routing={state.selection.style.routing}
              onRouting={(routing) => changeStyle({ routing })}
            />
          )}
        {!locked &&
          !state.editing &&
          !state.diagram &&
          state.tool === "select" &&
          editorRef.current &&
          state.selection?.bundle?.kind === "link" && (
            <BundleLinkMiniBar
              key={state.selection.ids[0]}
              editor={editorRef.current}
              route={state.selection.bundle.route}
            />
          )}
        {!locked &&
          !state.editing &&
          !state.diagram &&
          state.tool === "select" &&
          editorRef.current &&
          state.selection?.diagram && (
            <DiagramEditButton key={state.selection.ids[0]} editor={editorRef.current} />
          )}
        {state.editing?.rich && editorRef.current && !smartListShown && (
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

        {/* What floats over the canvas stays clear of the properties panel
            when that floats over it too. */}
        <div
          className="pointer-events-none absolute inset-y-0 left-0 *:pointer-events-auto"
          style={{ right: overlay ? PROPERTIES_WIDTH : 0 }}
        >
          <CanvasStatus status={status} readOnly={readOnly} save={save} newer={newer} />
          {/* The agent's new frames are labelled on the canvas (drawn); said here too. */}
          {state.agentFrames && state.agentFrames.length > 0 && (
            <span className="sr-only" role="status">
              {state.agentFrames.join(", ")}
            </span>
          )}
          {agentOn && agentWindow && (
            <AgentPanel
              projectId={projectId}
              pageId={pageId}
              pageName={pageName ?? "Страница"}
              canEdit={canEdit && !readOnly}
              onCollapse={() => openAgent(false)}
            />
          )}
          <CanvasToolbar
            editor={() => editorRef.current}
            state={state}
            locked={locked}
            viewOnly={readOnly}
            canExport={status === "synced"}
            exporting={projectExport}
            insert={{
              // Not on a page that takes no edits, not inside a diagram.
              open: locked || state.diagram ? null : palette,
              onOpenChange: setPalette,
              projectId,
              agent: agentOn,
              recent: inserting.recent,
              onChoose: (item) => {
                setPalette(null);
                inserting.insert(item);
              },
            }}
            // The export dialog; before the project is known, the page's PNG.
            onExport={() => (project ? setProjectExport(true) : void savePng())}
            onCorner={setCornerTaken}
          />
          {/* Above the toolbar when that reaches the corner (a line with no
              height the bubble sits on). */}
          {agentOn && !agentWindow && (
            <div
              className="absolute inset-x-0 h-0"
              style={{ bottom: cornerTaken ? BUBBLE_RAISED : 0 }}
            >
              <AgentBubble status={bubble} onOpen={() => openAgent(true)} />
            </div>
          )}
        </div>
      </div>
      {showProperties && pagePanel && (
        <PagePanel
          className={overlay ? "absolute inset-y-0 right-0 z-30 shadow-float" : undefined}
          pageName={pageName ?? "Страница"}
          pageId={pageId}
          project={project}
          frames={state.frames}
          onSelectFrame={(id) => {
            editorRef.current?.selectIds([id]);
            editorRef.current?.reveal([id]);
          }}
        />
      )}
      {showProperties && !pagePanel && (
        <ProjectStylePanel
          className={overlay ? "absolute inset-y-0 right-0 z-30 shadow-float" : undefined}
          projectId={projectId}
          target={panelTarget(state)}
          onResetRouting={
            state.selection?.types.includes("line")
              ? () => editorRef.current?.resetConnectors()
              : undefined
          }
          onArrange={
            state.selection && !state.diagram
              ? (op) => editorRef.current?.arrangeSelection(op)
              : // Inside a diagram: what is picked in it (the design's 2.5–2.9).
                state.diagram && arrangeablePick(state.selection)
                ? (op) => editorRef.current?.arrangeDiagramPick(op)
                : undefined
          }
          container={
            state.selection?.container && state.selection.ids.length === 1
              ? {
                  ...state.selection.container,
                  id: state.selection.ids[0] as string,
                  name: state.selection.text,
                  onChange: (patch) => editorRef.current?.setContainer(patch),
                  onRelease: () => editorRef.current?.releaseContainer(),
                  onAddChild: () => editorRef.current?.addChildContainer(),
                  onMoveRow: (row, by) => editorRef.current?.moveRow(row, by),
                  onSelect: (id) => {
                    editorRef.current?.selectIds([id]);
                    editorRef.current?.reveal([id]);
                  },
                }
              : undefined
          }
          newContainer={
            !state.selection && state.newContainer
              ? {
                  ...state.newContainer,
                  onChange: (patch) => editorRef.current?.setNewContainer(patch),
                }
              : undefined
          }
          er={
            state.selection?.er
              ? {
                  ...state.selection.er,
                  textOpen: erText,
                  onText: setErText,
                  editing: state.selection.diagram?.editing === true,
                  onEdit: () => editorRef.current?.enterDiagram(),
                  onChange: (patch) => editorRef.current?.setEr(patch),
                  onSelect: (table, column) => editorRef.current?.pickEr(table, column),
                  onRelation: (id) => editorRef.current?.pickErRelation(id),
                  onTable: (table, patch) => editorRef.current?.setErTable(table, patch),
                  onColumn: (table, column, patch) =>
                    editorRef.current?.setErColumn(table, column, patch),
                  onMoveColumn: (table, column, by) =>
                    editorRef.current?.moveErColumn(table, column, by),
                  onAddTable: () => editorRef.current?.addErTable(),
                  onAddColumn: (table) => editorRef.current?.addErColumn(table),
                  onRemoveTable: (table) => editorRef.current?.removeErTable(table),
                  onRemoveColumn: (table, column) =>
                    editorRef.current?.removeErColumn(table, column),
                  onLayout: () => editorRef.current?.arrangeErTables(),
                }
              : undefined
          }
          frame={
            state.selection?.types.every((type) => type === "frame")
              ? {
                  onAddSteps:
                    state.selection.canAddSteps && state.selection.ids.length === 1
                      ? () =>
                          state.selection &&
                          editorRef.current?.addSteps(state.selection.ids[0] as string)
                      : undefined,
                  clip: state.selection.clip,
                  onClip: (clip) => editorRef.current?.setClip(clip),
                  cover: coverControl,
                  sheet:
                    state.selection.sheet && state.selection.ids.length === 1
                      ? sheetPanel(state.selection.sheet, () => editorRef.current)
                      : undefined,
                }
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
            heading
              ? heading.title
              : state.selection && state.selection.ids.length > 1
                ? `Выбрано: ${state.selection.ids.length}`
                : state.selection?.form && state.selection.types[0] === "shape"
                  ? shapeInfo(state.selection.form).name
                  : undefined
          }
          caption={
            heading
              ? heading.caption
              : state.selection && state.selection.ids.length > 1
                ? selectionCaption(state.selection.kinds)
                : state.selection?.note
                  ? stickerCaption(state.selection.note, me?.id ?? null)
                  : state.selection?.container
                    ? containerHeading(state.selection.text, state.selection.container.settings)
                    : !state.selection && state.newContainer
                      ? "Новый · тяните рамку"
                      : state.editing?.smart
                        ? "Новый блок · тип по имени"
                        : state.selection
                          ? state.selection.text
                          : "Стиль для новых фигур"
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
            state.selection?.bundle
              ? {
                  ...state.selection.bundle,
                  onChange: (patch) => editorRef.current?.setBundle(patch),
                  onDissolve: () => editorRef.current?.dissolveBundle(),
                  onTakeOut: () => editorRef.current?.takeOutOfBundle(),
                  onSelectAll: () => editorRef.current?.selectBundle(),
                  onGather: () => editorRef.current?.gatherSelection(),
                  onFollow: (follow) => editorRef.current?.setBundleFollow(follow),
                  routing: state.selection.style.routing,
                  onRouting: (routing) => changeStyle({ routing }),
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
          component={
            state.selection?.component && state.selection.ids.length === 1
              ? {
                  ...state.selection.component,
                  onRename: (name) => {
                    const id = state.selection?.component?.id;
                    if (id) {
                      renameComponent.mutate(
                        { id, name },
                        {
                          onError: (error) =>
                            toastError(error, "Не удалось переименовать компонент"),
                        },
                      );
                    }
                  },
                  onUnlink: () => editorRef.current?.unlinkComponent(),
                  onDelete: () => {
                    const component = state.selection?.component;
                    if (!component) return;
                    // This page's instances keep what they show now.
                    editorRef.current?.keepInstanceCopies(component.id);
                    deleteComponent.mutate(component.id, {
                      onSuccess: () => toast.success(`Компонент «${component.name}» удалён`),
                      onError: (error) => toastError(error, "Не удалось удалить компонент"),
                    });
                  },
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
          mindmap={
            state.selection?.mindmap && state.selection.ids.length === 1
              ? {
                  ...state.selection.mindmap,
                  editing: state.selection.diagram?.editing === true,
                  onEdit: () => editorRef.current?.enterDiagram(),
                  textOpen: mindText,
                  onText: setMindText,
                  onLayout: (layout) => editorRef.current?.setMindLayout(layout),
                  onSettings: (patch) => editorRef.current?.setMindSettings(patch),
                  onNode: (item, patch) => editorRef.current?.setMindNode(item, patch),
                  onAddChild: () => editorRef.current?.addMindChild(),
                  onAddBranch: () => editorRef.current?.addMindBranch(),
                  onAddNode: () => editorRef.current?.addMindNode(),
                  onMove: (by) => editorRef.current?.moveMind(by),
                  onOutdent: () => editorRef.current?.outdentMind(),
                  onRemove: () => editorRef.current?.removeMind(),
                  onToBlocks: () => editorRef.current?.mindBranchToBlocks(),
                }
              : undefined
          }
          sequence={
            state.selection?.sequence && state.selection.ids.length === 1
              ? {
                  ...state.selection.sequence,
                  editing: state.selection.diagram?.editing === true,
                  onEdit: () => editorRef.current?.enterDiagram(),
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
                  onDisplay: (patch) => editorRef.current?.setSeqDisplay(patch),
                  onShowBlock: (id, page) => {
                    // Another page's block: that page opens with it selected.
                    if (page && page !== pageId) {
                      navigateRef.current(`/projects/${projectId}/pages/${page}?block=${id}`);
                      return;
                    }
                    editorRef.current?.selectIds([id]);
                    editorRef.current?.reveal([id]);
                  },
                  onMakeBlock: (id) =>
                    editorRef.current?.makeParticipantBlock(state.selection?.ids[0] ?? "", id),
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
          onWrap={
            state.selection?.canWrap && (state.selection.units > 1 || state.selection.group)
              ? () => editorRef.current?.wrapInContainer()
              : undefined
          }
          onWrapPreview={(on) => editorRef.current?.previewWrap(on)}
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
          mixed={state.selection?.mixed}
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

// Tools whose new shapes take the default style: with one of them on and
// nothing selected the panel shows that style («Стиль для новых фигур»).
const SHAPE_TOOLS: ReadonlySet<Tool> = new Set<Tool>([
  "rect",
  "ellipse",
  "triangle",
  "shape",
  "line",
]);

// The panel's heading for a sheet's stamp or legend picked on the canvas:
// «Штамп» / «Полный · лист 1 из 3», «Легенда» / «Собрана автоматически ·
// 7 строк». Null for anything else.
function sheetPartHeading(sheet: SheetState | null): { title: string; caption: string } | null {
  if (sheet?.part === "stamp" && sheet.stamp) {
    return { title: "Штамп", caption: stampCaption(sheet.stamp.fields, sheet.stamp.values) };
  }
  if (sheet?.part === "legend" && sheet.legend) {
    return { title: "Легенда", caption: legendCaption(sheet.legend.settings, sheet.legend.rows) };
  }
  return null;
}

// The frame panel's sheet sections, wired to the editor (frames.ts).
function sheetPanel(sheet: SheetState, editor: () => CanvasEditor | null): SheetPanel {
  return {
    ...sheet,
    onFormat: (format) => editor()?.setFrameFormat(format),
    onOrientation: (orientation) => editor()?.setFrameOrientation(orientation),
    onSize: (size) => editor()?.setFrameSize(size),
    onBounds: (on) => editor()?.setSheetBounds(on),
    onMargins: (mm) => editor()?.setPrintMargins(mm),
    onStamp: (on) => editor()?.setFrameStamp(on),
    onStampChange: (patch) => editor()?.setStamp(patch),
    onLegend: (on) => editor()?.setFrameLegend(on),
    onLegendChange: (patch) => editor()?.setLegend(patch),
  };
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

// The panel's heading for a diagram: «Диаграмма» / «Последовательность ·
// Оплата заказа» as an object; in its edit mode its kind / «Режим
// редактирования», or what is picked in it with its words («Сообщение» /
// «5 · INSERT payment»). Null for anything else.
function diagramHeading(selection: Selection): { title: string; caption: string } | null {
  const { diagram, sequence, mindmap, er } = selection;
  if (!diagram) return null;
  const kind = DIAGRAM_INFO[diagram.kind].name;
  if (!diagram.editing) {
    return { title: "Диаграмма", caption: diagram.frame ? `${kind} · ${diagram.frame}` : kind };
  }
  if (er?.picked) {
    const relation = er.settings.relations.find((r) => r.id === er.picked?.relation);
    if (relation) return { title: "Связь", caption: erRelationName(er.settings, relation) };
    const table = er.settings.tables.find((table) => table.id === er.picked?.table);
    // A column typed in place keeps the table's heading (the design's 2.9).
    const column =
      er.edit?.column === er.picked.column
        ? undefined
        : table?.table.columns.find((column) => column.id === er.picked?.column);
    const name = table ? [table.table.schema, table.table.name].filter(Boolean).join(".") : "";
    return {
      title: column ? "Колонка" : "Таблица",
      caption: column ? `${table?.table.name} · ${column.name}` : name || "Таблица",
    };
  }
  if (sequence?.participant) {
    const name = sequence.participant.name;
    return { title: "Участник", caption: diagram.frame ? `${name} · ${diagram.frame}` : name };
  }
  const item = sequence?.item;
  if (sequence && item) {
    switch (item.type) {
      case "message": {
        const messages = sequence.settings.items.filter((other) => other.type === "message");
        const n = messages.findIndex((other) => other.id === item.id) + 1;
        const numbered = sequence.settings.numbered !== false;
        return { title: "Сообщение", caption: numbered ? `${n} · ${item.text}` : item.text };
      }
      case "start":
        return { title: "Фрагмент", caption: [item.op, item.text].filter(Boolean).join(" · ") };
      case "else":
        return { title: "Ветка", caption: item.text || "иначе" };
      case "note":
        return { title: "Заметка", caption: item.text };
      case "divider":
        return { title: "Разделитель", caption: item.text };
      default:
        break;
    }
  }
  const picked = mindmap?.picked;
  if (picked) {
    const words = picked.node.text || "Без названия";
    return picked.depth === 0
      ? { title: "Центр", caption: `${words} · центр карты` }
      : { title: "Узел", caption: `${words} · ветка карты` };
  }
  return { title: kind, caption: "Режим редактирования" };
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

// Whether «Порядок» moves what is picked in the diagram being edited: a
// sequence's participant or row (not a fragment's «иначе» or end), a map's
// node other than the centre, a table's column.
function arrangeablePick(selection: Selection | null): boolean {
  const seq = selection?.sequence;
  if (seq?.participant) return true;
  if (seq?.item) return seq.item.type !== "else" && seq.item.type !== "end";
  const mind = selection?.mindmap?.picked;
  if (mind) return mind.depth > 0;
  return Boolean(selection?.er?.picked?.column);
}
