import { Application, Container, Graphics } from "pixi.js";
import type * as Y from "yjs";
import { addNode, deleteNode, observeNodes, readNodes, updateNode } from "./doc";
import {
  BOX_HANDLE_CURSORS,
  BOX_HANDLES,
  type BoxHandle,
  boxFromDrag,
  boxHandlePoint,
  type CanvasNode,
  type Handle,
  type LineNode,
  lineFromDrag,
  moveLineEnd,
  moveNode,
  nodeBounds,
  type Point,
  resizeBox,
  type ShapeType,
  topmostAt,
  trianglePoints,
} from "./geometry";
import {
  type Camera,
  panBy,
  screenToWorld,
  wheelZoomFactor,
  worldToScreen,
  zoomAt,
} from "./viewport";

export type Tool = "select" | ShapeType | "line";

export interface EditorState {
  tool: Tool;
  selectedId: string | null;
  zoom: number;
}

export interface EditorOptions {
  readOnly: boolean;
  dark: boolean;
  onChange(state: EditorState): void;
}

const STROKE_WIDTH = 2; // world units: scales with zoom like the drawing itself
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

const palette = (dark: boolean) =>
  dark ? { background: 0x09090b, stroke: 0xfafafa } : { background: 0xffffff, stroke: 0x000000 };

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
  private readonly preview = new Graphics();
  private readonly overlay = new Graphics();
  private readonly shapes = new Map<string, Graphics>();

  private camera: Camera = { x: 64, y: 64, zoom: 1 };
  private nodes: CanvasNode[] = [];
  private tool: Tool = "select";
  private selectedId: string | null = null;
  private interaction: Interaction = { kind: "idle" };
  private spaceDown = false;
  private shiftDown = false;
  private ready = false;
  private destroyed = false;
  private stopObserving: (() => void) | null = null;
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
      background: palette(this.options.dark).background,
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

    this.world.addChild(this.shapeLayer, this.preview);
    this.app.stage.addChild(this.world, this.overlay);

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("contextmenu", this.onContextMenu);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);

    this.resizeObserver.observe(this.host);
    this.stopObserving = observeNodes(this.doc, this.sync);
    this.sync();
    this.emit();
  }

  destroy(): void {
    this.destroyed = true;
    this.stopObserving?.();
    this.resizeObserver.disconnect();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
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
      this.app.renderer.background.color = palette(dark).background;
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
      this.emit();
    }
    this.render();
  };

  private emit(): void {
    this.options.onChange({
      tool: this.tool,
      selectedId: this.selectedId,
      zoom: this.camera.zoom,
    });
  }

  private render(): void {
    if (!this.ready) {
      return;
    }
    const { stroke } = palette(this.options.dark);
    this.world.position.set(this.camera.x, this.camera.y);
    this.world.scale.set(this.camera.zoom);

    const alive = new Set<string>();
    this.nodes.forEach((node, index) => {
      alive.add(node.id);
      let graphics = this.shapes.get(node.id);
      if (!graphics) {
        graphics = new Graphics();
        this.shapes.set(node.id, graphics);
      }
      this.shapeLayer.addChildAt(graphics, Math.min(index, this.shapeLayer.children.length));
      drawNode(graphics.clear(), node);
      graphics.stroke({ width: STROKE_WIDTH, color: stroke, join: "round", cap: "round" });
    });
    for (const [id, graphics] of this.shapes) {
      if (!alive.has(id)) {
        graphics.destroy();
        this.shapes.delete(id);
      }
    }

    this.renderPreview(stroke);
    this.renderSelection();
  }

  private renderPreview(stroke: number): void {
    this.preview.clear();
    const interaction = this.interaction;
    if (interaction.kind !== "draw") {
      return;
    }
    drawNode(this.preview, this.draftNode(interaction));
    this.preview.stroke({
      width: STROKE_WIDTH,
      color: stroke,
      alpha: 0.6,
      join: "round",
      cap: "round",
    });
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

  private selectedNode(): CanvasNode | undefined {
    return this.nodes.find((node) => node.id === this.selectedId);
  }

  private draftNode(draw: Extract<Interaction, { kind: "draw" }>): CanvasNode {
    if (draw.tool === "line") {
      return {
        id: "draft",
        type: "line",
        ...lineFromDrag(draw.start, draw.current, { constrain: this.shiftDown }),
      };
    }
    return {
      id: "draft",
      type: draw.tool,
      ...boxFromDrag(draw.start, draw.current, { square: this.shiftDown }),
    };
  }

  private localPoint(event: PointerEvent | WheelEvent): Point {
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
    this.preview.clear();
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

  private readonly onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (isTypingTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey) {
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

function withoutIdentity(node: CanvasNode) {
  const { id: _id, type: _type, ...fields } = node;
  return fields as Partial<Omit<LineNode, "id" | "type">>;
}

function drawNode(graphics: Graphics, node: CanvasNode): Graphics {
  switch (node.type) {
    case "rect":
      return graphics.rect(node.x, node.y, node.width, node.height);
    case "ellipse":
      return graphics.ellipse(
        node.x + node.width / 2,
        node.y + node.height / 2,
        node.width / 2,
        node.height / 2,
      );
    case "triangle":
      return graphics.poly(
        trianglePoints(node).flatMap((p) => [p.x, p.y]),
        true,
      );
    case "line":
      return graphics.moveTo(node.x1, node.y1).lineTo(node.x2, node.y2);
  }
}
