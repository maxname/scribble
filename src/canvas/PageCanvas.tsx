import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconCircle,
  IconLine,
  IconLock,
  IconPointer,
  IconSquare,
  IconTriangle,
  IconZoomIn,
  IconZoomOut,
} from "@tabler/icons-react";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";
import { type CollabStatus, useCollabDoc } from "@/collab/useCollabDoc";
import { Icon } from "@/components/icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Kbd } from "@/components/ui/kbd";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
// Type-only: the editor (and Pixi.js) load lazily in their own chunk.
import type { CanvasEditor, EditorState, Tool } from "./editor";
import { ProjectStylePanel } from "./ProjectStylePanel";
import type { StyleTarget } from "./StylePanel";
import type { NodeStyle } from "./style";
import { useDefaultStyle } from "./style-defaults";

const COLLAB_URL = import.meta.env.VITE_COLLAB_URL ?? "ws://127.0.0.1:1234";

const STATUS: Record<Exclude<CollabStatus, "unauthorized">, string> = {
  connecting: "Connecting…",
  synced: "Live",
  disconnected: "Reconnecting…",
};

const TOOLS: { tool: Tool; label: string; shortcut: string; icon: typeof IconPointer }[] = [
  { tool: "select", label: "Select", shortcut: "V", icon: IconPointer },
  { tool: "rect", label: "Rectangle", shortcut: "R", icon: IconSquare },
  { tool: "ellipse", label: "Ellipse", shortcut: "O", icon: IconCircle },
  { tool: "triangle", label: "Triangle", shortcut: "T", icon: IconTriangle },
  { tool: "line", label: "Line", shortcut: "L", icon: IconLine },
];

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
  const { doc, status, readOnly } = useCollabDoc(`page:${pageId}`, COLLAB_URL);
  const dark = useTheme().resolvedTheme === "dark";
  // Editing waits for authentication: until then we don't know whether the
  // connection is read-only, and the server would drop a viewer's edits anyway.
  const locked = readOnly || status !== "synced";

  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<CanvasEditor | null>(null);
  const [defaultStyle, updateDefaultStyle] = useDefaultStyle();
  const initial = useRef({ locked, dark, defaultStyle });
  initial.current = { locked, dark, defaultStyle };
  const [state, setState] = useState<EditorState>({
    tool: "select",
    selection: null,
    zoom: 1,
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
      });
      editorRef.current = editor;
      void editor.mount();
    });
    return () => {
      cancelled = true;
      editor?.destroy();
      editorRef.current = null;
    };
  }, [doc]);

  useEffect(() => {
    editorRef.current?.setReadOnly(locked);
  }, [locked]);

  useEffect(() => {
    editorRef.current?.setDark(dark);
  }, [dark]);

  useEffect(() => {
    editorRef.current?.setDefaultStyle(defaultStyle);
  }, [defaultStyle]);

  const changeStyle = (patch: Partial<NodeStyle>) => {
    updateDefaultStyle(patch);
    editorRef.current?.applyStyle(patch);
  };

  if (status === "unauthorized") {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon icon={IconLock} />
          </EmptyMedia>
          <EmptyTitle role="alert">Page deleted or access revoked</EmptyTitle>
          <EmptyDescription>
            This page is no longer available to you. Pick another page or ask the owner for access.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="flex h-full">
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <div ref={hostRef} className="absolute inset-0" />

        <div aria-live="polite" className="absolute top-2 right-2 flex items-center gap-1">
          {readOnly && status === "synced" && <Badge variant="outline">View only</Badge>}
          <Badge variant={status === "synced" ? "secondary" : "outline"}>
            {status !== "synced" && <Spinner data-icon="inline-start" />}
            {STATUS[status]}
          </Badge>
        </div>

        <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg">
          <ToggleGroup
            aria-label="Tools"
            spacing={1}
            value={[state.tool]}
            onValueChange={(value: string[]) => {
              const tool = value[0] as Tool | undefined;
              if (tool) {
                editorRef.current?.setTool(tool);
              }
            }}
          >
            {TOOLS.map(({ tool, label, shortcut, icon }) => (
              <Tooltip key={tool}>
                <TooltipTrigger
                  render={
                    <ToggleGroupItem
                      value={tool}
                      aria-label={label}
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
            ))}
          </ToggleGroup>
          <Separator orientation="vertical" className="mx-1 h-6" />
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Undo"
                  disabled={locked || !state.canUndo}
                  onClick={() => editorRef.current?.undo()}
                />
              }
            >
              <Icon icon={IconArrowBackUp} />
            </TooltipTrigger>
            <TooltipContent side="top">
              Undo <Kbd>⌘Z</Kbd>
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Redo"
                  disabled={locked || !state.canRedo}
                  onClick={() => editorRef.current?.redo()}
                />
              }
            >
              <Icon icon={IconArrowForwardUp} />
            </TooltipTrigger>
            <TooltipContent side="top">
              Redo <Kbd>⇧⌘Z</Kbd>
            </TooltipContent>
          </Tooltip>
          <Separator orientation="vertical" className="mx-1 h-6" />
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Zoom out"
                  onClick={() => editorRef.current?.zoomBy(1 / ZOOM_STEP)}
                />
              }
            >
              <Icon icon={IconZoomOut} />
            </TooltipTrigger>
            <TooltipContent side="top">
              Zoom out <Kbd>⌘ scroll</Kbd>
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  className="w-14 tabular-nums"
                  onClick={() => editorRef.current?.resetZoom()}
                />
              }
            >
              {Math.round(state.zoom * 100)}%
            </TooltipTrigger>
            <TooltipContent side="top">Reset to 100%</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Zoom in"
                  onClick={() => editorRef.current?.zoomBy(ZOOM_STEP)}
                />
              }
            >
              <Icon icon={IconZoomIn} />
            </TooltipTrigger>
            <TooltipContent side="top">
              Zoom in <Kbd>⌘ scroll</Kbd>
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
      {canEdit && !readOnly && (
        <ProjectStylePanel
          projectId={projectId}
          target={panelTarget(state)}
          onArrange={state.selection ? (op) => editorRef.current?.arrangeSelection(op) : undefined}
          title={
            state.selection && state.selection.ids.length > 1
              ? `${state.selection.ids.length} selected`
              : undefined
          }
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
