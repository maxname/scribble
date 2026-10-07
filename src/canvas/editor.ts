import { Application, Container, Graphics } from "pixi.js";
import type * as Y from "yjs";
import {
  CLIPBOARD_TYPE,
  clipboardText,
  parseClipboard,
  placeCopies,
  serializeNodes,
} from "./clipboard";
import {
  addNode,
  deleteNode,
  type GeometryPatch,
  type NewNode,
  observeNodes,
  readNodes,
  type StyledNode,
  updateNode,
  updateNodeStyle,
  updateNodeText,
} from "./doc";
import {
  BOX_HANDLE_CURSORS,
  BOX_HANDLES,
  type Box,
  type BoxHandle,
  boxFromDrag,
  boxHandlePoint,
  type CanvasNode,
  type Handle,
  lineFromDrag,
  moveLineEnd,
  moveNode,
  nodeBounds,
  type Point,
  resizeBox,
  type ShapeType,
  topmostAt,
} from "./geometry";
import { LABEL_FONTS, NodeView } from "./render";
import { canvasBackground, FONT_STACKS, type NodeStyle, resolveTextColor, toCss } from "./style";
import { LINE_HEIGHT, textBox, textResolution } from "./text";
import {
  type Camera,
  panBy,
  screenToWorld,
  wheelZoomFactor,
  worldToScreen,
  zoomAt,
} from "./viewport";

export type Tool = "select" | ShapeType | "line";

export interface Selection {
  id: string;
  type: CanvasNode["type"];
  style: NodeStyle;
}

export interface EditorState {
  tool: Tool;
  selection: Selection | null;
  zoom: number;
}

export interface EditorOptions {
  readOnly: boolean;
  dark: boolean;
  // Style for newly drawn nodes.
  defaultStyle: NodeStyle;
  onChange(state: EditorState): void;
}

const HIT_TOLERANCE = 6; // screen px
const HANDLE_SIZE = 8; // screen px
const SELECTION = 0x3b82f6;

const TOOL_KEYS: Record<string, Tool> = {
  v: "select",
  r: "rect",
  o: "ellipse",
  t: "triangle",
  l: "line",
};

type Interaction =
  | { kind: "idle" }
  | { kind: "pan"; pointerId: number; start: Point; camera: Camera }
  | { kind: "draw"; pointerId: number; tool: Exclude<Tool, "select">; start: Point; current: Point }
  | { kind: "move"; pointerId: number; id: string; start: Point; original: CanvasNode }
  | { kind: "resize"; pointerId: number; id: string; handle: Handle; original: CanvasNode };

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
    target.closest("[role=dialog], [role=alertdialog], [role=menu]") !== null
  );
}

// Infinite canvas for one page document. Shapes live in the Yjs document
// (see doc.ts); this class renders them with Pixi and turns pointer input into
// document edits. Pure math lives in geometry.ts / viewport.ts.
export class CanvasEditor {
  private readonly app = new Application();
  private readonly world = new Container();
  private readonly shapeLayer = new Container();
  private readonly preview = new NodeView();
  private readonly overlay = new Graphics();
  private readonly shapes = new Map<string, NodeView>();

  private camera: Camera = { x: 64, y: 64, zoom: 1 };
  private nodes: StyledNode[] = [];
  private tool: Tool = "select";
  private selectedId: string | null = null;
  private interaction: Interaction = { kind: "idle" };
  private spaceDown = false;
  private shiftDown = false;
  private ready = false;
  private destroyed = false;
  private stopObserving: (() => void) | null = null;
  private lastEmitted = "";
  // Label being edited in an HTML textarea laid over the shape.
  private editingId: string | null = null;
  // Repeated pastes of the same data cascade by one more grid step each.
  private lastPaste = "";
  private pasteStep = 0;
  private textarea: HTMLTextAreaElement | null = null;
  // Pixi's resizeTo only follows window resizes; the canvas sits in a resizable panel.
  private readonly resizeObserver = new ResizeObserver(() => this.app.queueResize());

  private readonly host: HTMLElement;
  private readonly doc: Y.Doc;
  private options: EditorOptions;

  constructor(host: HTMLElement, doc: Y.Doc, options: EditorOptions) {
    this.host = host;
    this.doc = doc;
    this.options = options;
  }

  async mount(): Promise<void> {
    await this.app.init({
      resizeTo: this.host,
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
      background: canvasBackground(this.options.dark),
    });
    if (this.destroyed) {
      this.app.destroy(true, { children: true });
      return;
    }
    this.ready = true;
    const canvas = this.app.canvas;
    canvas.style.display = "block";
    canvas.style.touchAction = "none";
    this.host.appendChild(canvas);

    this.world.addChild(this.shapeLayer, this.preview.root);
    this.app.stage.addChild(this.world, this.overlay);

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("contextmenu", this.onContextMenu);
    canvas.addEventListener("dblclick", this.onDoubleClick);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    document.addEventListener("copy", this.onCopy);
    document.addEventListener("cut", this.onCut);
    document.addEventListener("paste", this.onPaste);

    this.resizeObserver.observe(this.host);
    this.stopObserving = observeNodes(this.doc, this.sync);
    this.sync();
    this.emit();

    // Labels are rasterized on a canvas, which neither waits for nor triggers
    // web font loading: load the faces, then redraw with the real metrics.
    void Promise.allSettled(LABEL_FONTS.map((font) => document.fonts.load(font))).then(() =>
      this.redrawAll(),
    );
    document.fonts.addEventListener("loadingdone", this.redrawAll);
  }

  private readonly redrawAll = (): void => {
    if (this.destroyed) {
      return;
    }
    for (const view of this.shapes.values()) {
      view.invalidate();
    }
    this.render();
  };

  destroy(): void {
    this.destroyed = true;
    this.stopObserving?.();
    this.resizeObserver.disconnect();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    document.removeEventListener("copy", this.onCopy);
    document.removeEventListener("cut", this.onCut);
    document.removeEventListener("paste", this.onPaste);
    document.fonts.removeEventListener("loadingdone", this.redrawAll);
    this.textarea?.remove();
    for (const view of this.shapes.values()) {
      view.destroy();
    }
    this.shapes.clear();
    if (this.ready) {
      this.app.destroy(true, { children: true });
    }
  }

  // --- public controls (toolbar) ---

  setTool(tool: Tool): void {
    if (this.options.readOnly && tool !== "select") {
      return;
    }
    this.tool = tool;
    if (tool !== "select") {
      this.selectedId = null;
    }
    this.cancelInteraction();
    this.updateCursor();
    this.render();
    this.emit();
  }

  setReadOnly(readOnly: boolean): void {
    this.options = { ...this.options, readOnly };
    if (readOnly) {
      this.tool = "select";
      this.selectedId = null;
      this.cancelInteraction();
    }
    this.render();
    this.emit();
  }

  setDark(dark: boolean): void {
    this.options = { ...this.options, dark };
    if (this.ready) {
      this.app.renderer.background.color = canvasBackground(dark);
    }
    this.render();
  }

  zoomBy(factor: number): void {
    const { width, height } = this.host.getBoundingClientRect();
    this.camera = zoomAt(this.camera, { x: width / 2, y: height / 2 }, factor);
    this.render();
    this.emit();
  }

  resetZoom(): void {
    this.zoomBy(1 / this.camera.zoom);
  }

  setDefaultStyle(style: NodeStyle): void {
    this.options = { ...this.options, defaultStyle: style };
    this.render();
  }

  // Applies style changes to the selected node (the panel also updates the
  // defaults, so the next node is drawn the same way).
  applyStyle(patch: Partial<NodeStyle>): void {
    if (this.selectedId && !this.options.readOnly) {
      updateNodeStyle(this.doc, this.selectedId, patch);
    }
  }

  // Copies the selection next to it and selects the copy (⌘/Ctrl+D).
  duplicateSelection(): void {
    const node = this.selectedNode();
    if (node && !this.options.readOnly) {
      this.addCopies(placeCopies([node], this.visibleWorld(), 1));
    }
  }

  deleteSelection(): void {
    if (this.selectedId && !this.options.readOnly) {
      deleteNode(this.doc, this.selectedId);
      this.selectedId = null;
      this.render();
      this.emit();
    }
  }

  // --- document sync & rendering ---

  private readonly sync = (): void => {
    this.nodes = readNodes(this.doc);
    if (this.selectedId && !this.nodes.some((node) => node.id === this.selectedId)) {
      this.selectedId = null; // deleted by someone else
    }
    if (this.editingId && !this.nodes.some((node) => node.id === this.editingId)) {
      this.finishEditing();
    }
    this.render();
    this.emit(); // the selected node's style may have changed remotely
  };

  // Notifies React only when something it shows changed (sync runs on every
  // remote keystroke and drag step).
  private emit(): void {
    const node = this.selectedNode();
    const state: EditorState = {
      tool: this.tool,
      selection: node ? { id: node.id, type: node.type, style: node.style } : null,
      zoom: this.camera.zoom,
    };
    const key = JSON.stringify(state);
    if (key !== this.lastEmitted) {
      this.lastEmitted = key;
      this.options.onChange(state);
    }
  }

  private render(): void {
    if (!this.ready) {
      return;
    }
    const { dark } = this.options;
    const resolution = textResolution(this.camera.zoom, window.devicePixelRatio || 1);
    this.world.position.set(this.camera.x, this.camera.y);
    this.world.scale.set(this.camera.zoom);

    const alive = new Set<string>();
    this.nodes.forEach((node, index) => {
      alive.add(node.id);
      let view = this.shapes.get(node.id);
      if (!view) {
        view = new NodeView();
        this.shapes.set(node.id, view);
      }
      this.shapeLayer.addChildAt(view.root, Math.min(index, this.shapeLayer.children.length));
      view.draw(node, dark, {
        textResolution: resolution,
        hideLabel: node.id === this.editingId,
      });
    });
    for (const [id, view] of this.shapes) {
      if (!alive.has(id)) {
        view.destroy();
        this.shapes.delete(id);
      }
    }

    this.renderPreview();
    this.renderSelection();
    this.positionTextarea();
  }

  // --- clipboard ---

  // Clipboard shortcuts belong to the canvas only when nothing else (a text
  // field, a dialog or menu) has the focus.
  private ownsClipboard(): boolean {
    return this.ready && !this.destroyed && !isTypingTarget(document.activeElement);
  }

  private readonly onCopy = (event: ClipboardEvent): void => {
    const node = this.selectedNode();
    if (!node || !event.clipboardData || !this.ownsClipboard()) {
      return;
    }
    event.preventDefault();
    const data = serializeNodes([node]);
    event.clipboardData.setData(CLIPBOARD_TYPE, data);
    event.clipboardData.setData("text/plain", clipboardText([node]));
    this.lastPaste = data;
    this.pasteStep = 0;
  };

  private readonly onCut = (event: ClipboardEvent): void => {
    this.onCopy(event);
    if (event.defaultPrevented) {
      this.deleteSelection();
    }
  };

  private readonly onPaste = (event: ClipboardEvent): void => {
    const data = event.clipboardData?.getData(CLIPBOARD_TYPE);
    if (!data || this.options.readOnly || !this.ownsClipboard()) {
      return;
    }
    event.preventDefault();
    const nodes = parseClipboard(data);
    this.pasteStep = data === this.lastPaste ? this.pasteStep + 1 : 1;
    this.lastPaste = data;
    this.addCopies(placeCopies(nodes, this.visibleWorld(), this.pasteStep));
  };

  private addCopies(copies: NewNode[]): void {
    let last: string | null = null;
    this.doc.transact(() => {
      for (const copy of copies) {
        last = addNode(this.doc, copy);
      }
    });
    if (last) {
      this.selectedId = last;
      this.tool = "select";
      this.render();
      this.emit();
    }
  }

  // The part of the world currently on screen.
  private visibleWorld(): Box {
    const { width, height } = this.host.getBoundingClientRect();
    const topLeft = screenToWorld(this.camera, { x: 0, y: 0 });
    const bottomRight = screenToWorld(this.camera, { x: width, y: height });
    return {
      x: topLeft.x,
      y: topLeft.y,
      width: bottomRight.x - topLeft.x,
      height: bottomRight.y - topLeft.y,
    };
  }

  // --- label editing ---

  private startEditing(id: string): void {
    const node = this.nodes.find((candidate) => candidate.id === id);
    if (!node || node.type === "line" || this.options.readOnly) {
      return;
    }
    this.finishEditing();
    this.cancelInteraction();
    this.selectedId = id;
    this.editingId = id;
    const textarea = document.createElement("textarea");
    textarea.setAttribute("aria-label", "Shape text");
    textarea.spellcheck = false;
    textarea.value = node.text;
    Object.assign(textarea.style, {
      position: "absolute",
      margin: "0",
      padding: "0",
      border: "none",
      outline: "none",
      background: "transparent",
      resize: "none",
      overflow: "hidden",
      whiteSpace: "pre-wrap",
      overflowWrap: "anywhere",
      zIndex: "1",
    });
    textarea.addEventListener("input", () => {
      updateNodeText(this.doc, id, textarea.value);
      this.positionTextarea();
    });
    textarea.addEventListener("keydown", (event) => {
      // Esc or ⌘/Ctrl+Enter leaves editing; plain Enter is a new line.
      if (event.key === "Escape" || (event.key === "Enter" && (event.metaKey || event.ctrlKey))) {
        event.preventDefault();
        this.finishEditing();
      }
    });
    textarea.addEventListener("blur", () => this.finishEditing());
    this.textarea = textarea;
    this.host.appendChild(textarea);
    this.render();
    this.emit();
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  }

  private finishEditing(): void {
    if (!this.textarea) {
      return;
    }
    const textarea = this.textarea;
    this.textarea = null;
    this.editingId = null;
    textarea.remove();
    this.render();
    this.emit();
  }

  // Keeps the textarea over the label: same box, font and alignment, scaled
  // with the zoom, grown to fit its content.
  private positionTextarea(): void {
    const textarea = this.textarea;
    const node = this.nodes.find((candidate) => candidate.id === this.editingId);
    if (!textarea || !node || node.type === "line") {
      return;
    }
    const { style } = node;
    const zoom = this.camera.zoom;
    const box = textBox(node);
    const topLeft = worldToScreen(this.camera, { x: box.x, y: box.y });
    Object.assign(textarea.style, {
      left: `${topLeft.x}px`,
      width: `${box.width * zoom}px`,
      fontFamily: FONT_STACKS[style.fontFamily],
      fontSize: `${style.fontSize * zoom}px`,
      lineHeight: String(LINE_HEIGHT),
      fontWeight: style.bold ? "600" : "400",
      fontStyle: style.italic ? "italic" : "normal",
      textDecoration: style.underline ? "underline" : "none",
      textAlign: style.textAlign,
      color: toCss(resolveTextColor(style, this.options.dark)),
      height: "auto",
    });
    const height = Math.max(textarea.scrollHeight, style.fontSize * LINE_HEIGHT * zoom);
    const boxHeight = box.height * zoom;
    const offset =
      style.verticalAlign === "top"
        ? 0
        : style.verticalAlign === "bottom"
          ? boxHeight - height
          : (boxHeight - height) / 2;
    textarea.style.height = `${height}px`;
    textarea.style.top = `${topLeft.y + offset}px`;
  }

  private renderPreview(): void {
    const interaction = this.interaction;
    this.preview.root.visible = interaction.kind === "draw";
    if (interaction.kind === "draw") {
      this.preview.draw(this.draftNode(interaction), this.options.dark, { alpha: 0.6 });
    }
  }

  // Selection outline and handles are drawn in screen space so they keep their
  // size at any zoom.
  private renderSelection(): void {
    this.overlay.clear();
    const node = this.selectedNode();
    if (!node) {
      return;
    }
    if (node.type === "line") {
      const a = worldToScreen(this.camera, { x: node.x1, y: node.y1 });
      const b = worldToScreen(this.camera, { x: node.x2, y: node.y2 });
      this.overlay.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 1, color: SELECTION });
      for (const p of [a, b]) {
        this.drawHandle(p);
      }
      return;
    }
    const bounds = nodeBounds(node);
    const topLeft = worldToScreen(this.camera, { x: bounds.x, y: bounds.y });
    this.overlay
      .rect(topLeft.x, topLeft.y, bounds.width * this.camera.zoom, bounds.height * this.camera.zoom)
      .stroke({ width: 1, color: SELECTION });
    for (const handle of BOX_HANDLES) {
      this.drawHandle(worldToScreen(this.camera, boxHandlePoint(bounds, handle)));
    }
  }

  private drawHandle(p: Point): void {
    const half = HANDLE_SIZE / 2;
    this.overlay
      .rect(p.x - half, p.y - half, HANDLE_SIZE, HANDLE_SIZE)
      .fill({ color: 0xffffff })
      .stroke({ width: 1, color: SELECTION });
  }

  // --- helpers ---

  private selectedNode(): StyledNode | undefined {
    return this.nodes.find((node) => node.id === this.selectedId);
  }

  private draftNode(draw: Extract<Interaction, { kind: "draw" }>): StyledNode {
    const style = this.options.defaultStyle;
    if (draw.tool === "line") {
      return {
        id: "draft",
        type: "line",
        ...lineFromDrag(draw.start, draw.current, { constrain: this.shiftDown }),
        style,
        text: "",
      };
    }
    return {
      id: "draft",
      type: draw.tool,
      ...boxFromDrag(draw.start, draw.current, { square: this.shiftDown }),
      style,
      text: "",
    };
  }

  private localPoint(event: MouseEvent): Point {
    const rect = this.app.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private handleAt(screen: Point): Handle | null {
    const node = this.selectedNode();
    if (!node || this.options.readOnly) {
      return null;
    }
    const near = (p: Point) =>
      Math.abs(p.x - screen.x) <= HANDLE_SIZE && Math.abs(p.y - screen.y) <= HANDLE_SIZE;
    if (node.type === "line") {
      if (near(worldToScreen(this.camera, { x: node.x1, y: node.y1 }))) return "start";
      if (near(worldToScreen(this.camera, { x: node.x2, y: node.y2 }))) return "end";
      return null;
    }
    const bounds = nodeBounds(node);
    return (
      BOX_HANDLES.find((handle) =>
        near(worldToScreen(this.camera, boxHandlePoint(bounds, handle))),
      ) ?? null
    );
  }

  private nodeAt(screen: Point): CanvasNode | undefined {
    return topmostAt(
      this.nodes,
      screenToWorld(this.camera, screen),
      HIT_TOLERANCE / this.camera.zoom,
    );
  }

  private setCursor(cursor: string): void {
    if (this.ready) {
      this.app.canvas.style.cursor = cursor;
    }
  }

  private updateCursor(screen?: Point): void {
    this.setCursor(this.cursorFor(screen));
  }

  private cursorFor(screen?: Point): string {
    const interaction = this.interaction;
    if (interaction.kind === "pan") return "grabbing";
    if (this.spaceDown) return "grab";
    if (interaction.kind === "draw" || this.tool !== "select") return "crosshair";
    if (interaction.kind === "move") return "move";
    if (interaction.kind === "resize") return handleCursor(interaction.handle);
    if (!screen || this.options.readOnly) return "default";
    const handle = this.handleAt(screen);
    if (handle) return handleCursor(handle);
    return this.nodeAt(screen) ? "move" : "default";
  }

  private cancelInteraction(): void {
    this.interaction = { kind: "idle" };
    this.preview.root.visible = false;
  }

  // --- input ---

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.button === 2 || this.interaction.kind !== "idle") {
      return;
    }
    const screen = this.localPoint(event);
    const world = screenToWorld(this.camera, screen);
    this.shiftDown = event.shiftKey;
    this.app.canvas.setPointerCapture(event.pointerId);

    const wantsPan = event.button === 1 || this.spaceDown;
    if (wantsPan) {
      this.interaction = {
        kind: "pan",
        pointerId: event.pointerId,
        start: screen,
        camera: this.camera,
      };
    } else if (this.options.readOnly) {
      // Viewers can only look around: dragging pans.
      this.interaction = {
        kind: "pan",
        pointerId: event.pointerId,
        start: screen,
        camera: this.camera,
      };
    } else if (this.tool !== "select") {
      this.interaction = {
        kind: "draw",
        pointerId: event.pointerId,
        tool: this.tool,
        start: world,
        current: world,
      };
    } else {
      const handle = this.handleAt(screen);
      const selected = this.selectedNode();
      const hit = handle ? selected : this.nodeAt(screen);
      if (handle && selected) {
        this.interaction = {
          kind: "resize",
          pointerId: event.pointerId,
          id: selected.id,
          handle,
          original: selected,
        };
      } else if (hit) {
        this.selectedId = hit.id;
        this.interaction = {
          kind: "move",
          pointerId: event.pointerId,
          id: hit.id,
          start: world,
          original: hit,
        };
        this.emit();
      } else {
        // Empty space: deselect and pan.
        this.selectedId = null;
        this.interaction = {
          kind: "pan",
          pointerId: event.pointerId,
          start: screen,
          camera: this.camera,
        };
        this.emit();
      }
    }
    this.updateCursor(screen);
    this.render();
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    const screen = this.localPoint(event);
    const world = screenToWorld(this.camera, screen);
    this.shiftDown = event.shiftKey;
    const interaction = this.interaction;

    switch (interaction.kind) {
      case "idle":
        this.updateCursor(screen);
        return;
      case "pan":
        this.camera = panBy(
          interaction.camera,
          screen.x - interaction.start.x,
          screen.y - interaction.start.y,
        );
        this.render();
        return;
      case "draw":
        interaction.current = world;
        this.render();
        return;
      case "move": {
        const moved = moveNode(
          interaction.original,
          world.x - interaction.start.x,
          world.y - interaction.start.y,
        );
        updateNode(this.doc, interaction.id, withoutIdentity(moved));
        return;
      }
      case "resize": {
        const original = interaction.original;
        if (original.type === "line") {
          const handle = interaction.handle as "start" | "end";
          updateNode(
            this.doc,
            interaction.id,
            withoutIdentity(moveLineEnd(original, handle, world, { constrain: event.shiftKey })),
          );
        } else {
          updateNode(
            this.doc,
            interaction.id,
            resizeBox(original, interaction.handle as BoxHandle, world, { square: event.shiftKey }),
          );
        }
        return;
      }
    }
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    const interaction = this.interaction;
    if (interaction.kind === "idle" || interaction.pointerId !== event.pointerId) {
      return;
    }
    if (this.app.canvas.hasPointerCapture(event.pointerId)) {
      this.app.canvas.releasePointerCapture(event.pointerId);
    }
    if (interaction.kind === "draw" && event.type === "pointerup") {
      interaction.current = screenToWorld(this.camera, this.localPoint(event));
      this.shiftDown = event.shiftKey;
      const { id: _draft, ...node } = this.draftNode(interaction);
      this.selectedId = addNode(this.doc, node);
      this.tool = "select"; // like Figma: back to selection after drawing
    }
    this.cancelInteraction();
    this.updateCursor(this.localPoint(event));
    this.render();
    this.emit();
  };

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      this.camera = zoomAt(this.camera, this.localPoint(event), wheelZoomFactor(event.deltaY));
      this.emit();
    } else {
      const dx = event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX;
      const dy = event.shiftKey && event.deltaX === 0 ? 0 : event.deltaY;
      this.camera = panBy(this.camera, -dx, -dy);
    }
    this.render();
  };

  private readonly onDoubleClick = (event: MouseEvent): void => {
    if (this.options.readOnly || this.tool !== "select") {
      return;
    }
    const node = this.nodeAt(this.localPoint(event));
    if (node && node.type !== "line") {
      this.startEditing(node.id);
    }
  };

  private readonly onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (isTypingTarget(event.target)) {
      return;
    }
    // ⌘/Ctrl+D duplicates (and keeps the browser from bookmarking the page).
    if (
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      event.key.toLowerCase() === "d" &&
      this.selectedId
    ) {
      event.preventDefault();
      this.duplicateSelection();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    this.shiftDown = event.shiftKey;
    if (event.code === "Space") {
      event.preventDefault();
      if (!this.spaceDown) {
        this.spaceDown = true;
        this.updateCursor();
      }
      return;
    }
    if (event.key === "Escape") {
      if (this.interaction.kind === "draw") {
        this.cancelInteraction();
      } else if (this.tool !== "select") {
        this.tool = "select";
      } else {
        this.selectedId = null;
      }
      this.updateCursor();
      this.render();
      this.emit();
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      this.deleteSelection();
      return;
    }
    if (event.key === "Enter" && this.selectedId) {
      event.preventDefault();
      this.startEditing(this.selectedId);
      return;
    }
    const tool = TOOL_KEYS[event.key.toLowerCase()];
    if (tool && !event.repeat) {
      this.setTool(tool);
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.shiftDown = event.shiftKey;
    if (event.code === "Space") {
      this.spaceDown = false;
      this.updateCursor();
    }
  };

  private readonly onBlur = (): void => {
    this.spaceDown = false;
    this.shiftDown = false;
  };
}

function handleCursor(handle: Handle): string {
  return handle === "start" || handle === "end" ? "crosshair" : BOX_HANDLE_CURSORS[handle];
}

// Geometry fields only: what a move or resize writes back.
function withoutIdentity(node: CanvasNode): GeometryPatch {
  const { id: _id, type: _type, style: _style, ...fields } = node as StyledNode;
  return fields;
}
