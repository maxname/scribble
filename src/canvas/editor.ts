import {
  Application,
  CanvasTextMetrics,
  Container,
  Graphics,
  Rectangle,
  Text,
  TextStyle,
} from "pixi.js";
import {
  type ContainerGeometryPatch,
  type ContainerInfo,
  type ContainerPatch,
  type ContainerScene,
  type ContainerSettings,
  capturedChildren,
  centerOf,
  childContainerBox,
  containerInfo,
  containerLayoutPatches,
  containerRows,
  containerScene,
  containerTagBox,
  copyHolder,
  holderAt,
  laidOutChild,
  layoutsTouched,
  moveRowPatches,
  newLanes,
  nodeLookup,
  parseContainer,
  patchContainer,
  resizeRow,
  rowEdgeAt,
  rowHeaderAt,
  wrapPlan,
  zoneChipLabel,
  zoneName,
} from "./container";
// Pixi compiles its shader and uniform sync code with `new Function`, which the
// page's CSP forbids (no 'unsafe-eval', docker/web-config.sh); this swaps in its
// eval-free versions.
import "pixi.js/unsafe-eval";
import { containerInk, DEFAULT_CONTAINER_COLOR, ZONE_NAMES } from "@shared/containers";
import type { ProjectPageBlocks } from "@shared/page-blocks";
import type { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { AGENT_FRAME_LABEL, AGENT_FRAME_PAD, AgentMarks, agentFrameTag } from "@/agent/agent-marks";
import {
  type EditRecord,
  type RollbackResult,
  rollbackEdits,
  type WriteResult,
} from "@/agent/edits";
import type { DiagramFormat } from "../diagram/detect";
import { type Pasted, readPaste } from "../diagram/paste";
import { offsetNodes } from "../diagram/to-nodes";
import { type AlignOp, alignDeltas, distributeDeltas, scaleBox, scaleNodes } from "./align";
import { type ArrangeOp, arrange, arrangeSteps } from "./arrange";
import type { BlockBadges, Replicas } from "./block-meta";
import { type BlockPort, MAX_PORTS, nearestSide, portTag } from "./block-ports";
import {
  type Bundle,
  type BundleResult,
  type BundleSelection,
  type BundleSettings,
  bundleAt,
  bundleBand,
  bundleChip,
  bundledLabelHome,
  bundleLabelLine,
  bundleSelection,
  crossingGroup,
  crossingLines,
  emptyBundles,
  gatherSettings,
  gatherTarget,
  linkBundle,
  movedOffset,
  pickLink,
  trunkLineId,
  wholeBundle,
} from "./bundle";
import {
  dissolveBundle,
  followBundle,
  gatherBundle,
  leaveBundle,
  takeOutOfBundle,
  updateBundle,
} from "./bundle-doc";
import {
  CALLOUT_FONT,
  type CalloutKind,
  type CalloutSettings,
  calloutHeight,
  calloutPrinted,
  footnoteLetter,
  leaderPath,
  parseCallout,
} from "./callout";
import { loadCanvasFonts } from "./canvas-fonts";
import { type CanvasPrefs, DEFAULT_CANVAS_PREFS } from "./canvas-prefs";
import type { CatalogBlock } from "./catalog";
import {
  assignCopyIds,
  CLIPBOARD_TYPE,
  type Copy,
  clipboardText,
  NEWER_CLIPBOARD,
  placeBeside,
  placeCopies,
  readClipboard,
  serializeNodes,
} from "./clipboard";
import {
  type ComponentIndex,
  canSaveAsComponent,
  instanceCount,
  instanceOf,
  masterFields,
  masterPatch,
  type ProjectComponent,
  patchComponent,
} from "./components";
import {
  anchorPoint,
  anchorPoints,
  boxCenter,
  channelFraction,
  type LineEnd,
  linesBoundTo,
  portFraction,
  portGroups,
  portKey,
  resolveConnectors,
  SIDE_DIRECTION,
  type StyledLine,
  type StyledShape,
  shapeMap,
  sidePoint,
} from "./connectors";
import {
  besideSpot,
  blocksToMindmap,
  blocksToSequence,
  convertBlocked,
  convertibleBlocks,
  participantKindOf,
  pasteSpot,
  sharedFrame,
  sheetArea,
} from "./convert";
import { drawExtent, overlaps, staleViews, viewBox } from "./cull";
import { type DeskLayout, deskLayout, deskNode, deskSheet, NO_DESK } from "./desk";
import {
  CORNER_HANDLES,
  type CornerHandle,
  contentCorner,
  DIAGRAM_INFO,
  type DiagramKind,
  diagramInset,
  EDIT_FRAME_RADIUS,
  EDIT_REVEAL_COVER,
  EDIT_TAG_HEIGHT,
  editFrame,
  editRevealBox,
  editTagPlace,
  escapeAction,
  fitDiagram,
  freeSpot,
  inEditFrame,
  isDiagramKind,
  pressAction,
  resizeDiagram,
  sameBox,
  toLocal,
  toWorld,
  toWorldBox,
} from "./diagram";
import { type DiagramPeer, diagramPeers } from "./diagram-presence";
import {
  addNode,
  changedNodeIds,
  deleteNode,
  deleteNodes,
  type GeometryPatch,
  geometryOf,
  MAX_ICONS,
  MAX_TEXT_LENGTH,
  type NewNode,
  NodeReader,
  observeNodes,
  positionOf,
  readNodes,
  type StyledNode,
  setOrder,
  tidyBundles,
  updateNode,
  updateNodeRich,
  updateNodeStyle,
  updateNodeText,
  writeNodeFields,
} from "./doc";
import {
  addErColumn,
  addErTable,
  arrangeEr,
  connectEr,
  type ErColumnPatch,
  type ErPick,
  type ErSettings,
  type ErTablePatch,
  type ErWritten,
  erDrawnColumn,
  erHit,
  erKeepPick,
  erTabPick,
  erWrite,
  layoutEr,
  moveErColumn,
  parseEr,
  placeErTable,
  removeErColumn,
  removeErTable,
  setErColumn,
  setErTable,
  starterEr,
} from "./er-diagram";
import { parseErDdl } from "./er-text";
import { DEFAULT_EXPORT_SCALE, exportOutput } from "./export-size";
import { decisionLabel, FLOW_INFO, flowStyle, isFlowKind } from "./flow";
import {
  ancestors,
  descendants,
  dropGroup,
  type FrameTree,
  formatPatch,
  frameAt,
  frameOrientation,
  frameTree,
  grownFrame,
  mmToPx,
  newFrameName,
  type Orientation,
  orientationPatch,
  outermost,
  PRINT_MARGINS,
  resizedFormat,
  type SheetCorner,
  type SheetFormat,
  type SheetPart,
  sheetCaption,
  sheetPartChip,
  toFront,
  visibleAt,
} from "./frames";
import {
  type Binding,
  BOX_HANDLE_CURSORS,
  BOX_HANDLES,
  type Box,
  type BoxHandle,
  boxFromDrag,
  boxHandlePoint,
  type CanvasNode,
  GRID,
  type Handle,
  hitTest,
  type LineNode,
  lineFromDrag,
  linePath,
  moveLineEnd,
  nodeBounds,
  type Point,
  resizeBox,
  type ShapeNode,
  type ShapeType,
  SIDES,
  type Side,
  snap,
  snapPoint,
} from "./geometry";
import {
  chainOf,
  chainsAfterGrouping,
  chainsAfterRenaming,
  chainsAfterUngrouping,
  chainsLeavingGroups,
  gatheredOrder,
  groupMembers,
  groupName,
  groupPath,
  inContext,
  MAX_GROUP_NAME,
  nextGroupName,
  remapCopiedGroups,
  selectedGroup,
  selectedUnits,
  unitGroup,
  unitIds,
} from "./groups";
import { type GuideSnap, guideTargets, snapToGuides } from "./guides";
import { History } from "./history";
import {
  boxHolds,
  diagramHoverChip,
  NO_PLUS,
  nextPlus,
  type PlusState,
  plusPlaces,
  plusSize,
  plusUnder,
  plusWake,
} from "./hover";
import { type IconLook, isPlain } from "./icon-look";
import { ImageCache } from "./images";
import { type Gap, LineCrossings, lineGaps } from "./jumps";
import { dragBundleLabel, dragLabel } from "./label-drag";
import {
  FRAME_LABEL_GAP,
  FRAME_LABEL_SIZE,
  frameLabelPlace,
  frameNameFieldWidth,
  MIND_TEXT,
  mindTextPlace,
  TEXT_RENDERING,
} from "./label-layout";
import { diagramRows, layerName } from "./layers";
import {
  gatherLegend,
  type LegendRow,
  type LegendSettings,
  legendRows,
  repeatedLegend,
} from "./legend";
import { branchToBlocks } from "./mind-blocks";
import {
  addChild,
  addSibling,
  findNode,
  layoutMindmap,
  type MindColor,
  type MindLayout,
  type MindmapLayout,
  type MindmapSettings,
  type MindNode,
  type MindPlus,
  mindColors,
  mindHit,
  mindNeighbour,
  mindPlusAt,
  moveNode,
  outdent,
  parseMindmap,
  removeNode,
  reparent,
  updateTree,
  walk,
} from "./mindmap";
import { parseOutline, toOutline } from "./mindmap-text";
import {
  dashSegments,
  FRAME_RADIUS,
  nodeOutline,
  roundedPolygon,
  roundedPolyline,
} from "./outline";
import type { PaletteTab } from "./palette";
import { mixedStyleKeys } from "./panel-values";
import {
  type BlockIndex,
  blockIndex,
  blockSheets,
  crossLink,
  crossPage,
  type ElsewherePage,
  linkElsewhere,
  NO_INDEX,
  participantsFor,
  shownParticipant,
} from "./participant-links";
import { plusHintAt } from "./plus-hint";
import {
  controlPath,
  insertBend,
  moveBend,
  removeBend,
  segmentMidpoints,
  simplifyBends,
  subtractBox,
} from "./polyline";
import { extractCanvas } from "./readback";
import { type MaybePlaced, readingOrder } from "./reading-order";
import {
  canRefer,
  detachReferrers,
  localCopy,
  participantMessages,
  type Referrer,
  referrerLabel,
  referrersOf,
  referrerWhat,
} from "./refs";
import {
  baselineShift,
  type DrawOptions,
  freeUnusedGradients,
  labelLayout,
  NodeView,
  richLabelLayout,
  type SheetDraw,
  textElementSize,
  unhintCanvasText,
} from "./render";
import { mindMarksWidth } from "./render-mindmap";
import type { SequenceSelection } from "./render-sequence";
import { richFromDom, richToHtml, taskBoxAt, toggleTask } from "./rich-dom";
import { hasFormatting, richFromPlain, richPlain } from "./rich-text";
import { deriveScene } from "./scene";
import {
  groupDelta,
  marqueeBox,
  nodesInBox,
  nodesTouchingBox,
  toggled,
  translateNode,
  unionBounds,
} from "./selection";
import { chipTitle, layoutChipLabel, sizeChipLabel } from "./selection-chip";
import {
  type FragmentOp,
  insertIndex,
  insertParticipant,
  itemSpan,
  layoutSequence,
  lifelineAt,
  MAX_PARTICIPANTS,
  type MessageKind,
  moveItem,
  moveItemTo,
  moveParticipantTo,
  nextTone,
  PARTICIPANT_INFO,
  type Participant,
  type ParticipantKind,
  parseSequence,
  participantsFromBlocks,
  removeItem,
  removeParticipant,
  type SeqDensity,
  type SeqItem,
  type SeqTone,
  type SequenceLayout,
  type SequenceSettings,
  sequenceHit,
  wrapItem,
} from "./sequence";
import {
  boundaryY,
  emptyCardArea,
  emptyPlace,
  gapAt,
  gripPlace,
  HEAD_NAME,
  headGaps,
  headSlot,
  type MessageDraft,
  messageWordsAnchor,
  type SeqEditState,
  type SeqPlaces,
  settleDraft,
  slotX,
} from "./sequence-edit";
import {
  aliases,
  isMermaidSequence,
  parseMermaidSequence,
  plantUmlToMermaid,
  type TextError,
  toMermaid,
} from "./sequence-text";
import { mixRgb, type ShapeId, type ShapeKind, shapeInfo } from "./shapes";
import type { LineSheetLink, SheetLink } from "./sheet-links";
import { shortcutKey } from "./shortcuts";
import {
  SMART_SLOT,
  type SmartOption,
  smartChoiceKey,
  smartChoices,
  smartLook,
} from "./smart-block";
import {
  type FrameStamp,
  parseFrameStamp,
  projectSheets,
  type SheetRef,
  type StampFields,
  type StampValues,
  sheetLabel,
  stampValues,
} from "./stamp";
import { frameSteps, nextStep, parseStep, type StepRow, stepRows } from "./steps";
import {
  autoHeight,
  noteByline,
  parseNote,
  STICKER_BOXES,
  type StickerColor,
  type StickerNote,
  stickerStyle,
  stickerTie,
} from "./sticker";
import {
  BUILT_IN_PRESETS,
  colorAlpha,
  DEFAULT_STYLE,
  FONT_STACKS,
  FRAME_STYLE,
  type NodeStyle,
  resolveColor,
  type StylePreset,
  textColorCss,
  toCss,
  withAlpha,
} from "./style";
import { type DocumentSurface, documentSurface } from "./surface";
import { parsePath } from "./svg-path";
import type { TemplateCopy } from "./templates";
import { blockOrigin, ellipsize, iconBoxes, lineLabelBox, textResolution } from "./text";
import { sizeChanged, TEXT_DEFAULTS, TEXT_LOOK } from "./text-element";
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
  ids: string[];
  // The selection is one diagram (a sequence or a mind map): its kind, the
  // name of the frame holding it (null: on the page) and whether it is
  // being edited (its own mode).
  diagram: { kind: DiagramKind; frame: string | null; editing: boolean } | null;
  // Distinct node types in the selection.
  types: CanvasNode["type"][];
  // Each selected node's type, in order (the heading's "Прямоугольник × 3").
  kinds: CanvasNode["type"][];
  // How many shapes (a frame counting with its content) align/distribute moves.
  shapes: number;
  // The panel shows (and edits from) the topmost selected node's style.
  style: NodeStyle;
  // The style fields the selected nodes differ on (the panel's «Смешано»).
  mixed: (keyof NodeStyle)[];
  // The topmost selected shape's icons (asset ids); empty for lines.
  icons: string[];
  // How they look (by asset id; plain ones absent).
  iconLooks: Record<string, IconLook>;
  // How many blocks on the page show each of them.
  iconUses: Record<string, number>;
  // The topmost selected frame cuts off its content.
  clip: boolean;
  // The topmost selected node's label, first line (the panel's caption).
  text: string;
  // The topmost selected line has hand-made bends or moved runs.
  bent: boolean;
  // The topmost selected node is on the page itself (not in a frame).
  topLevel: boolean;
  // The selection is exactly one group: its id, name and how many units
  // (nodes or groups) it holds.
  group: { id: string; name: string; count: number } | null;
  // How many units (groups, or nodes outside groups) are selected.
  units: number;
  // The topmost selected block's form (rect, ellipse, triangle or a library
  // shape); null for lines and frames.
  form: ShapeId | null;
  // Some selected unit is a group (ungrouping applies).
  hasGroups: boolean;
  // The topmost selected sticker's note, and the element it is attached to.
  note: StickerNote | null;
  // The topmost selected frame as a sheet: its format, margins, stamp and
  // legend (frames.ts).
  sheet: SheetState | null;
  // The topmost selected frame has steps and no list of them yet.
  canAddSteps: boolean;
  // The topmost selected line's or block's step, and the next free one.
  step: { value: string | null; next: string } | null;
  // The topmost selected step list's rows.
  stepRows: StepRow[] | null;
  // The topmost selected line's or block's link to another sheet, and the
  // sheets it may point at.
  sheetLink: { value: LineSheetLink | SheetLink | null; sheets: SheetRef[] } | null;
  // The topmost selected callout: its settings and the block it is about.
  callout: { settings: CalloutSettings; target: { id: string; name: string } | null } | null;
  // The topmost selected container: its settings, its rows, the layout it
  // is in and how many lines cross its boundary (container.ts).
  container: ContainerInfo | null;
  // The topmost selected sequence diagram: its scenario (names from the
  // participants' blocks), what is picked in it, the blocks a participant
  // may stand for and the scenario as Mermaid with each item's line.
  sequence: {
    settings: SequenceSettings;
    item: SeqItem | null;
    participant: Participant | null;
    // The page's blocks a participant may stand for: the kind it would take
    // from the block, the block's form and the frame holding it (null: the
    // page).
    blocks: {
      id: string;
      name: string;
      kind: ParticipantKind;
      form: string;
      frame: string | null;
      // Its first icon (the lists show it as the block's tile).
      icon?: string;
    }[];
    // The project's other pages and their blocks a participant may stand
    // for (the block index, participant-links.ts), and this page's id.
    elsewhere: readonly ElsewherePage[];
    pageId: string | null;
    // Each participant with the block it stands for (null: its own): the
    // block's name and form, the sheet it is on (null: the page) and whether
    // that is the diagram's sheet.
    links: {
      participant: string;
      name: string;
      block: {
        id: string;
        name: string;
        form: string;
        sheet: string | null;
        here: boolean;
        // Its words are formatted: the participant's name is not changed
        // from the diagram.
        formatted: boolean;
        // Another page's block (its name comes from the block index).
        page?: { id: string; name: string };
        // Its first icon, and how many sheets show it (itself, references
        // and diagrams standing for it: participant-links.ts `blockSheets`).
        icon?: string;
        sheets: number;
      } | null;
      // It stands for a block no longer on the page (deleted without
      // asking), or one the index of another page no longer lists: it shows
      // the name and icon it keeps, the link stays.
      lost: boolean;
    }[];
    text: string;
    lines: Record<string, number>;
  } | null;
  // The topmost selected mind map: its tree, the picked node (with its
  // parent and depth), the sheets a node may link to and the outline.
  mindmap: {
    settings: MindmapSettings;
    // The picked node, with the colour it wears (its branch's, as drawn).
    picked: {
      node: MindNode;
      depth: number;
      parentLayout: MindLayout;
      color: MindColor;
    } | null;
    sheets: { frameId: string; label: string }[];
    text: string;
    lines: Record<string, number>;
  } | null;
  // The topmost selected data model: its tables and relations, what is
  // picked in it and the column being renamed in place (its edit mode). Its
  // DDL is written only while the card shows it (er-text.ts).
  er: {
    settings: ErSettings;
    picked: ErPick | null;
    edit: { table: string; column: string } | null;
    // «Связь колонок» armed from this column (`linkErColumn`).
    link: { table: string; column: string } | null;
  } | null;
  // Edge bundles the selection is or can make (bundle.ts bundleSelection).
  bundle: BundleSelection | null;
  // The topmost selected frame or blocks can get a security zone.
  canAddZone: boolean;
  // «В контейнер» applies: blocks or containers (a group's too) of one level.
  canWrap: boolean;
  // A port of the selected block, picked on the canvas, and its lines.
  port: (BlockPort & { lines: string[] }) | null;
  // The topmost selected block's replicas and badges.
  meta: { replicas: Replicas | null; badges: BlockBadges | null } | null;
  attachedTo: { id: string; name: string } | null;
  // The topmost selected block stands for another one (refs.ts): that block,
  // or null when it is gone.
  ref: { id: string; name: string } | null;
  isRef: boolean;
  // The selection has blocks that can be duplicated as references.
  canRefer: boolean;
  // The topmost selected block is an instance of a project component
  // (components.ts): which, its name (the cached one when the component is
  // gone — `deleted`) and how many instances of it the page holds.
  component: { id: string; name: string; deleted: boolean; count: number } | null;
  // A single block that can be saved as a component.
  canSaveComponent: boolean;
}

// A frame as a sheet, for the panel (frames.ts, stamp.ts, legend.ts).
export interface SheetState {
  format: SheetFormat;
  orientation: Orientation;
  width: number;
  height: number;
  // «Показывать границы листа».
  bounds: boolean;
  // Print margins (mm); null: off.
  margins: number | null;
  // A top-level frame: the sheet's stamp and legend can be switched on.
  decor: boolean;
  // Its stamp: the fields and what it shows (defaults, the sheet's number).
  stamp: { fields: FrameStamp; values: StampValues } | null;
  // Its legend: the settings and every row the frame offers.
  legend: { settings: LegendSettings; rows: LegendRow[] } | null;
  // Without a legend of its own: the sheet whose legend shows here too
  // («На каждом листе»), by name.
  repeated: string | null;
  // Its stamp or legend picked on the canvas (the panel is that part's).
  part: SheetPart | null;
}

// A top-level frame of the page (the page panel's «Фреймы»).
export interface PageFrame {
  id: string;
  name: string;
  format: SheetFormat;
  orientation: Orientation;
}

export interface EditorState {
  tool: Tool;
  // The library shape the shape tool draws (the «last used» button).
  shapeKind: ShapeKind;
  // A link to another sheet under the pointer (its thumbnail is shown), at
  // the tag's bottom-left on screen.
  sheetHover: { pageId: string; frameId: string; x: number; y: number } | null;
  // The diagram being edited in its own mode (its items are picked and
  // changed only then): which, its kind and the name of the frame holding it
  // (null: on the page).
  diagram: { id: string; kind: DiagramKind; frame: string | null; peers?: DiagramPeer[] } | null;
  selection: Selection | null;
  zoom: number;
  // A label being edited; `rich`: a block's, with the formatting toolbar.
  // `sticker`: the colour of the sticker being edited. `smart`: the name of
  // a block just made is typed and the catalog has blocks for it (listed
  // under it — smart-block.ts `smartOptions` —, `active` highlighted).
  editing: {
    id: string;
    rich: boolean;
    sticker: StickerColor | null;
    smart: { text: string; active: number } | null;
  } | null;
  canUndo: boolean;
  canRedo: boolean;
  // A mind map node's words being typed, where the canvas draws them (screen
  // px; label-layout.ts `mindTextPlace`): their top and height, and the x
  // that stays put as they change — their left edge, right edge or middle by
  // `align`; in their font (CSS) and colour.
  mindEdit: {
    item: string;
    text: string;
    anchor: number;
    top: number;
    height: number;
    align: "left" | "right" | "center";
    fontSize: number;
    fontWeight: string;
    color: string;
    // A pill's words: the canvas draws the pill as the field (white, ringed),
    // so the input is bare.
    bare: boolean;
  } | null;
  // Deleting blocks or sheets other frames refer to: what refers to them,
  // waiting for «только этот блок» / «везде» / cancel.
  // Each referrer: its sheet, what it is («участник «Airflow»») and, for a
  // participant, how many messages go with it.
  deleteUsed: {
    names: string[];
    referrers: {
      id: string;
      kind: Referrer["kind"];
      frame: string | null;
      what: string;
      label: string;
      messages: number;
    }[];
    refs: number;
  } | null;
  // The page's top-level frames in z-order (the page panel lists them).
  frames: PageFrame[];
  // While the container tool is on: what the next one drawn gets (the
  // panel's «Новый контейнер») and the size of the one being drawn.
  newContainer?: {
    capture: boolean;
    settings: ContainerSettings;
    size: { width: number; height: number } | null;
  } | null;
  // The sequence being edited: what the page shows over it (its places:
  // `seqPlaces`, read after each frame). Absent or null: none.
  seqEdit?: SeqEditState | null;
  // The agent's new frames labelled «… · Новый фрейм · агент» now (while its
  // edits are outlined: src/agent/agent-marks.ts), as drawn.
  agentFrames?: string[];
}

export interface EditorOptions {
  readOnly: boolean;
  dark: boolean;
  // Style for newly drawn nodes.
  defaultStyle: NodeStyle;
  onChange(state: EditorState): void;
  // ⇧⌘E: the page saves a PNG (it knows the file name).
  onExport?(): void;
  // The bytes of a library image (icons in shapes); without it icons are not
  // drawn.
  loadAsset?(id: string): Promise<Blob>;
  // Image files pasted while shapes are selected: the page uploads them to the
  // library and resolves with their asset ids (added to those shapes).
  uploadImages?(files: File[]): Promise<string[]>;
  // The look icons get when added to a block (the user's icon style).
  iconStyle?(): IconLook | null;
  // A short message for the user (e.g. why the selection cannot be grouped).
  onNotice?(message: string): void;
  // A link to a sheet on another page: open that page on it.
  onOpenSheet?(pageId: string, frameId: string): void;
  // «/»: the «+ Вставить» palette on «Всё»; Shift+A: on «Блоки».
  onInsertPalette?(tab: PaletteTab): void;
  // ⌘K on the canvas: the agent's command bar.
  onCommand?(): void;
  // Pasted text that is diagram code (Mermaid, PlantUML, draw.io): the page
  // offers to put it in as a diagram.
  onDiagramPaste?(text: string, format: DiagramFormat): void;
  // The view to open with (where the page was left), and where it is now
  // (reported a moment after it stops moving, and on destroy).
  camera?: Camera;
  onCamera?(camera: Camera): void;
  // The canvas' background, grid snapping and guides (setCanvasPrefs later).
  canvas?: CanvasPrefs;
  // An instance's form, words or icons edited (components.ts): the page
  // writes these master fields into the component's document. The editor
  // has shown them already (and cached them in the instance).
  onComponentEdit?(componentId: string, patch: Record<string, unknown>): void;
}

// The canvas' line grid («Фон · Сетка»): fainter than the dots, as it runs
// all the way across.
const GRID_LINE = "rgb(40 33 29 / 0.07)";
// A sheet's caption above its top-right corner: this far from its name, and
// shown only when the name keeps this much room (screen px).
const SHEET_CAPTION_GAP = 12;
const SHEET_CAPTION_NAME = 48;
const HIT_TOLERANCE = 6; // screen px
const HANDLE_SIZE = 8; // screen px
const BEND_RADIUS = 4.5; // screen px
// Segments shorter than this on screen get no midpoint handle.
const MIN_SEGMENT_FOR_MIDPOINT = 32; // screen px
// How close a line end must come to a side anchor to attach to it.
const ANCHOR_REACH = 12; // screen px
// A label dropped this close to its line snaps back onto it.
// Views of nodes off screen: this many of the most recently hidden are kept
// however long ago they went; the rest go once hidden for VIEW_TTL, up to
// EVICT_BATCH at a time while the browser is idle. Showing a kept view is
// cheap, making it again is not (a zoom-out over a big page that has to make
// thousands takes ~10× longer), but each holds its own Pixi objects (~20 KB
// and its GPU buffers).
const KEPT_VIEWS = 1500;
const VIEW_TTL = 30_000; // ms
const EVICT_BATCH = 100;
// The agent's edits on the canvas, outlined until the next action.
const AGENT_MARK_COLOR = 0x2f8f5b;

// Writes the agent's edits into the page; returns what they touched and how
// to undo each (src/agent/edits.ts).
export type AgentWriteResult = WriteResult;
export type AgentWriter = (doc: Y.Doc) => AgentWriteResult;
const SELECTION_WIDTH = 1.5; // screen px
// The marquee's corner rounding (screen px).
const MARQUEE_RADIUS = 6;
// The dashed box round several selected nodes stands this far off them.
const MULTI_PAD = 4; // screen px
// Round a selected bundle's band (screen px).
const BAND_PAD = 10;
const END_HANDLE_SIZE = 9; // screen px
// Under a selected shape: its size, in a small ring-coloured chip (its
// font is loaded with the others, canvas-fonts.ts).
const SIZE_CHIP_GAP = 7; // screen px
// Other people's cursors: an arrow in their colour with a name chip.
const CURSOR_PATH = [4, 3, 11, 20, 13.5, 12.5, 21, 10]; // arrow, 24px box
const CURSOR_SCALE = 0.75;

// Who I am to others on this page (cursor colour and name).
export interface CursorUser {
  id: string;
  name: string;
  color: string;
}

interface CursorView {
  root: Container;
  shape: Graphics;
  text: Text;
}

// The editor's agent at work on this page (src/agent/activity.ts), as shared
// through the page's awareness: what it locks, its box and cursor.
export interface AgentPresence {
  label: string;
  area: string[];
  box: Box | null;
  cursor: Point | null;
}

interface AgentView {
  root: Container;
  frame: Graphics;
  chip: Graphics;
  text: Text;
  cursor: CursorView;
}

const MAX_AGENT_AREA = 500;

const finitePoint = (value: unknown): value is Point =>
  typeof value === "object" &&
  value !== null &&
  Number.isFinite((value as Point).x) &&
  Number.isFinite((value as Point).y);

// Another client's agent state, checked (awareness is untrusted).
function parseAgent(value: unknown): AgentPresence | null {
  if (typeof value !== "object" || value === null) return null;
  const { label, area, box, cursor } = value as Record<string, unknown>;
  if (typeof label !== "string" || !Array.isArray(area)) return null;
  const okBox =
    finitePoint(box) && Number.isFinite((box as Box).width) && Number.isFinite((box as Box).height);
  return {
    label: label.slice(0, 80),
    area: area.filter((id): id is string => typeof id === "string").slice(0, MAX_AGENT_AREA),
    box: okBox ? (box as Box) : null,
    cursor: finitePoint(cursor) ? cursor : null,
  };
}

// Frame names: muted, semibold in the ring colour when selected (placed by
// label-layout.ts `frameLabelPlace`; the field renaming one takes this too).
const frameLabelStyle = (fontWeight: "500" | "600", fill: number) =>
  new TextStyle({ fontFamily: FONT_STACKS.sans, fontSize: FRAME_LABEL_SIZE, fontWeight, fill });
// How close (screen px) a dragged block's edge or centre must come to a
// neighbour's to line up with it.
const GUIDE_REACH = 6;
// How near (screen px) the selected block's edge offers «Добавить порт».
const ADD_PORT_REACH = 5;
// The pointer id of a line drawn without a press («Связь»).
const RUBBER_BAND = -1;

// Pasted words with no line longer than this keep their width (auto width).
const PASTE_AUTO_WIDTH = 80;
// How near (screen px) a press picks a bundle's route; how far above its
// fork the trunk's grip sits.
const BUNDLE_HIT = 12;
const GRIP_RISE = 24;

// The gap (world px) to the block a «+» adds (the rings' size: hover.ts).
const PLUS_GAP = 64;
// A sequence being edited: how near (screen px) a press must come to a
// picked item's ⋮⋮ grip, and the band (screen px) a pulled message's target
// lifeline is shown with.
const SEQ_GRIP_REACH = 9;
const SEQ_TARGET_BAND = 12;
// The dashed ghost of where dragged blocks started.
const GHOST_COLOR = 0xa39a94;

// Marks the editor's own transaction writing containers' layouts (it is not
// settled again: `settleLayouts`).
const SETTLING = "container-layout";

// Stickers, containers and diagrams resize from their corners only
// (the design draws a container's four, 4.3–4.4).
const handlesOf = (node: StyledNode, zoom: number): readonly BoxHandle[] =>
  node.type === "sticker" || node.type === "container" || isDiagramKind(node.type)
    ? CORNER_HANDLES
    : node.type === "text"
      ? node.height * zoom < TEXT_CORNERS_FROM
        ? TEXT_SIDES
        : TEXT_HANDLES
      : BOX_HANDLES;

// A text's height follows its words: its sides and corners set its width —
// its sides alone while it is a line or two on screen (the corners would sit
// on them).
const TEXT_HANDLES: readonly BoxHandle[] = ["nw", "ne", "e", "se", "sw", "w"];
const TEXT_SIDES: readonly BoxHandle[] = ["e", "w"];
const TEXT_CORNERS_FROM = 40; // screen px
// How far out of a text's box its editing ring goes (screen px).
const TEXT_RING_PAD = 3;

// A block's form by name («База данных», «Прямоугольник»).
function blockForm(block: StyledNode): string {
  if (block.type === "shape") return shapeInfo(block.kind ?? "rect").name;
  return block.type === "rect" || block.type === "ellipse" || block.type === "triangle"
    ? shapeInfo(block.type).name
    : "";
}

const TOOL_KEYS: Record<string, Tool> = {
  v: "select",
  r: "rect",
  o: "ellipse",
  // T is the text tool (as in Figma); the triangle has no letter.
  t: "text",
  f: "frame",
  l: "line",
  s: "sticker",
};

// Where a line end would attach: a shape, optionally a side and the slot on
// it (`slot`/`count`: the end's position among the side's ends).
type ConnectTarget = Binding & { t?: number; slot?: number; count?: number };

type Interaction =
  | { kind: "idle" }
  | { kind: "pan"; pointerId: number; start: Point; camera: Camera }
  // A bundle's trunk moved by its grip (`offset`: where it was).
  | { kind: "bundle"; pointerId: number; block: string; start: Point; offset: Point | undefined }
  | {
      kind: "draw";
      pointerId: number;
      tool: Exclude<Tool, "select">;
      start: Point;
      current: Point;
      // Lines: shapes the ends attach to.
      startBinding: ConnectTarget | null;
      endBinding: ConnectTarget | null;
    }
  | {
      kind: "move";
      pointerId: number;
      start: Point;
      // The node under the pointer snaps to the grid; the rest follow it.
      grabbed: CanvasNode;
      // The selection and everything inside selected frames.
      originals: CanvasNode[];
      // The frame the moved nodes would be dropped into (null: the page);
      // undefined until the pointer moves.
      target?: string | null;
      // What the moved blocks lined up with (smart guides), and where they
      // started from (drawn as a ghost).
      guides?: GuideSnap | null;
    }
  // `touch` (⌥/Alt held): whatever the marquee touches, not only what lies in it.
  | {
      kind: "marquee";
      pointerId: number;
      start: Point;
      current: Point;
      base: string[];
      touch: boolean;
    }
  // Dragging a mind map's branch to another parent (a click picks it).
  | { kind: "mindDrag"; pointerId: number; id: string; item: string; start: Point; current: Point }
  // Pulling a new message from a lifeline of the selected sequence diagram.
  | {
      kind: "seqMessage";
      pointerId: number;
      id: string;
      from: string;
      start: Point;
      current: Point;
    }
  // Dragging a participant of the sequence being edited by its head, or a
  // picked item by its grip, to another place (`moved`: past a click).
  | {
      kind: "seqHead" | "seqItem";
      pointerId: number;
      id: string;
      target: string;
      start: Point;
      current: Point;
      moved: boolean;
    }
  // Pulling a row's far edge (a «Ряды» container's): its height; the rows
  // after it move with their content (`settleLayouts`).
  | { kind: "row"; pointerId: number; rows: string; row: string }
  // Pressed a block's «+»: a click continues with a block beside it, a drag
  // draws a line from that side.
  | { kind: "plus"; pointerId: number; id: string; side: Side; start: Point }
  // Dragging bend `index` of a line (`original` already contains it when the
  // bend was just pulled out of a segment midpoint).
  | { kind: "bend"; pointerId: number; id: string; index: number; original: LineNode }
  // Dragging a middle run of an orthogonal line across (its channel on `axis`).
  | { kind: "channel"; pointerId: number; id: string; axis: "x" | "y" }
  // Dragging a line's label along (and beside) the line's resolved path;
  // `home`: where it sits when not dragged (null: no place attracts it);
  // `bundled`: a bundled link's, on its own part (stored as `bundleLabel`).
  | {
      kind: "label";
      pointerId: number;
      id: string;
      path: Point[];
      home: number | null;
      bundled: boolean;
    }
  // Dragging a bundle's own words along its shared runs (label-drag.ts
  // dragBundleLabel; stored as its settings' `labelAt`).
  | { kind: "bundleLabel"; pointerId: number; block: string }
  | { kind: "resize"; pointerId: number; id: string; handle: Handle; original: CanvasNode }
  // A diagram's box pulled by a corner (its content stays as it is).
  | {
      kind: "diagramBox";
      pointerId: number;
      id: string;
      handle: CornerHandle;
      original: StyledNode & ShapeNode;
      // The content's box on the canvas, which the box keeps holding.
      content: Box;
    }
  // Several nodes scaled together by a handle of the box round them.
  | {
      kind: "scale";
      pointerId: number;
      handle: BoxHandle;
      box: Box;
      originals: StyledNode[];
    };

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
  // Library images for shapes' icons (null: icons are not drawn).
  private readonly images: ImageCache | null;
  private readonly world = new Container();
  private readonly shapeLayer = new Container();
  private readonly preview = new NodeView();
  private readonly overlay = new Graphics();
  private readonly shapes = new Map<string, NodeView>();
  // Views of nodes gone off screen, by when (oldest first): the oldest are
  // dropped while the canvas is idle once there are many (`staleViews`).
  private readonly hiddenViews = new Map<string, number>();
  private evictRequest: { cancel(): void } | null = null;
  // Which frame each node is in (frames.ts), and per frame the container its
  // content is drawn in (masked when the frame clips).
  private tree: FrameTree = { parent: new Map(), children: new Map() };
  private readonly frameGroups = new Map<string, FrameGroup>();
  // Names above top-level frames, in screen space (constant size), and where
  // they are (screen) for hit tests.
  private readonly frameLabels = new Container();
  private readonly frameLabelTexts = new Map<string, Text>();
  // Behind the name of the frame nodes are being dropped into (and the
  // agent's new frames' tags).
  private readonly frameLabelChip = new Graphics();
  // «✦ Новый фрейм · агент» over the agent's new frames (agent-marks.ts).
  private readonly agentTagTexts = new Map<string, Text>();
  // Smart guides' chips (names, gap sizes) while dragging.
  private readonly guideChips = new Container();
  // «Клик — такой же блок рядом · тяните — связь» by a hovered «+».
  private readonly plusHint = new Container();
  // «Последовательность · двойной клик — редактировать» by a hovered diagram.
  private readonly hoverChip = new Container();
  private readonly hoverChipBg = new Graphics();
  private readonly hoverChipText = new Text({
    text: "",
    style: new TextStyle({ fontFamily: FONT_STACKS.sans, fontSize: 11.5, fill: 0xfdfaf8 }),
  });
  // «Добавить порт» by the selected block's edge.
  private readonly addPortHint = new Container();
  // «В контейнер» under the pointer (the mini bar's or the panel's button):
  // the container it would make is previewed (`renderWrapPreview`).
  private wrapPreview = false;
  private readonly wrapTag = new Text({
    text: "Новый контейнер · ⌥⌘G",
    style: new TextStyle({ fontFamily: FONT_STACKS.sans, fontSize: 11, fontWeight: "600" }),
  });
  // The two hints' pills: white, tinted with the desk's hint tone.
  private readonly hintPills: Graphics[] = [];
  private readonly sizeChip = new Container();
  private readonly sizeChipBg = new Graphics();
  private readonly sizeChipText = new Text({
    text: "",
    style: new TextStyle({
      fontFamily: FONT_STACKS.mono,
      fontSize: 10,
      fontWeight: "500",
      fill: 0xffffff,
    }),
  });
  // The type tag on the dashed frame round the diagram being edited (its icon
  // and kind, white on the ring colour), and the kind it shows.
  private readonly diagramTag = new Container();
  private readonly diagramTagBg = new Graphics();
  private readonly diagramTagIcon = new Graphics();
  private readonly diagramTagText = new Text({
    text: "",
    style: new TextStyle({
      fontFamily: FONT_STACKS.sans,
      fontSize: 11.5,
      fontWeight: "600",
      fill: 0xffffff,
    }),
  });
  private diagramTagKind: DiagramKind | null = null;
  // The name of the selected group, on a ring-coloured chip above its box.
  private readonly groupChip = new Container();
  private readonly groupChipBg = new Graphics();
  private readonly groupChipText = new Text({
    text: "",
    style: new TextStyle({
      fontFamily: FONT_STACKS.sans,
      fontSize: 11,
      fontWeight: "600",
      fill: 0xffffff,
    }),
  });
  // What the shape tool draws, and where the pointer last was (canvas px).
  private shapeKind: ShapeKind = "database";
  private lastPointer: Point | null = null;
  // Whether the pointer is over the canvas (`lastPointer` stays after it left).
  private pointerInside = false;
  // The groups entered by double-clicking, outermost first (groups.ts);
  // empty: clicks pick whole groups.
  private context: string[] = [];
  // Live cursors (awareness of the page document).
  private awareness: Awareness | null = null;
  private me: CursorUser | null = null;
  // The colour of the next sticker: the one picked last.
  private stickerColor: StickerColor = "yellow";
  private readonly cursorLayer = new Container();
  private readonly cursorViews = new Map<number, CursorView>();
  // Agents at work on this page (mine too), and what others' agents lock.
  private readonly agentViews = new Map<number, AgentView>();
  private agentLocks = new Set<string>();
  private agentLockKey = "";
  private myAgent: AgentPresence | null = null;
  private pendingCursor: Point | null | undefined;
  private cursorFrame = 0;
  // The dot grid painted behind the (transparent) canvas: last CSS applied.
  private backgroundCss = "";
  private frameLabelRects = new Map<string, Box>();
  // Nodes my own transactions changed since they were last drawn: only
  // these are sized to their content (a diagram's layout, a callout's words),
  // so opening a page never writes to it (the «Сохранено» pill stays away)
  // and clients measuring text slightly differently don't take turns.
  private readonly fitDue = new Set<string>();

  private camera: Camera = { x: 64, y: 64, zoom: 1 };
  private reportedCamera: Camera | null = null;
  private pendingCamera: Camera | null = null;
  private cameraTimer = 0;
  private nodes: StyledNode[] = [];
  // Where lines are broken for lines crossing over them (`lineGaps`), kept
  // up to date from one sync to the next by `crossings`.
  private gaps = new Map<string, readonly Gap[]>();
  // Containers' pills, what their views draw and crossings, per document
  // change.
  private containers: ContainerScene = {
    marks: new Map(),
    draws: new Map(),
    crossings: new Map(),
  };
  // Laid-out containers this editor's changes touched, to settle when no
  // drag is under way (`settleLayouts`).
  private unsettled = new Set<string>();
  private readonly crossings = new LineCrossings();
  private tool: Tool = "select";
  // In selection order; operations use document (z-) order.
  private selectedIds: string[] = [];
  // Outlined while its row in «Структура страницы» is hovered.
  private hoverId: string | null = null;
  private interaction: Interaction = { kind: "idle" };
  private spaceDown = false;
  private shiftDown = false;
  private ready = false;
  private destroyed = false;
  private stopObserving: (() => void) | null = null;
  private lastEmitted = "";
  // Label being edited in an HTML textarea laid over the shape.
  private editingId: string | null = null;
  // The block whose bundle's words are being typed (startBundleLabel).
  private editingBundle: string | null = null;
  // A block just made (drawn, put in from the palette, added by a «+»):
  // while it is the only selection, typing its label is the smart block's.
  private fresh: string | null = null;
  // A text just put on the canvas (the text tool, a pasted text): its
  // putting in and its first words are one undo step, and when it is left
  // empty it goes without leaving a step behind (text-element.ts).
  private newText: string | null = null;
  // The smart block while its name is typed: the words, the highlighted row;
  // `typed` once a key went in, `done` once a type was chosen or the name
  // ended (a new line).
  private smart: {
    id: string;
    text: string;
    active: number;
    typed: boolean;
    done: boolean;
  } | null = null;
  // Repeated pastes of the same data cascade by one more grid step each.
  private lastPaste = "";
  private pasteStep = 0;
  // A block's text is edited with formatting in a contenteditable element.
  private textarea: HTMLTextAreaElement | HTMLDivElement | null = null;
  private history: History | null = null;
  // Shape a line end would attach to (highlighted while drawing/dragging ends).
  private connectTarget: ConnectTarget | null = null;
  // What the agent's last edits added or changed, outlined in green until
  // the next action (its new frames labelled meanwhile).
  private readonly marks = new AgentMarks();
  // Pixi's resizeTo only follows window resizes; the canvas sits in a resizable
  // panel. Resized in the next frame, right before it is drawn (a canvas is
  // blank once resized), what comes into view included.
  private resized = false;
  private readonly resizeObserver = new ResizeObserver(() => {
    this.resized = true;
    this.requestFrame();
  });
  // The canvas is drawn on demand (no ticker): at most once a frame, after
  // something on it changed. Then the overlays following it are told.
  private frameRequest = 0;
  private readonly frameListeners = new Set<() => void>();

  private readonly host: HTMLElement;
  private readonly doc: Y.Doc;
  // The page's nodes, parsed again only where they changed.
  private readonly reader: NodeReader;
  private options: EditorOptions;

  constructor(host: HTMLElement, doc: Y.Doc, options: EditorOptions) {
    // Words measured and drawn as the fields editing them lay them out.
    unhintCanvasText();
    this.host = host;
    this.doc = doc;
    this.reader = new NodeReader(doc);
    this.options = options;
    if (options.camera) {
      this.camera = { ...options.camera };
    }
    this.canvasPrefs = options.canvas ?? DEFAULT_CANVAS_PREFS;
    this.images = options.loadAsset ? new ImageCache(options.loadAsset, () => this.render()) : null;
  }

  // --- the canvas as the user likes it (canvas-prefs.ts) ---

  private canvasPrefs: CanvasPrefs = DEFAULT_CANVAS_PREFS;

  // The background behind the sheets, grid snapping and guides changed.
  setCanvasPrefs(prefs: CanvasPrefs): void {
    this.canvasPrefs = prefs;
    this.render();
  }

  // The step what is drawn, moved and resized snaps to: the grid, or whole
  // px with «Привязка к сетке» off.
  private get grid(): number {
    return this.canvasPrefs.snap ? GRID : 1;
  }

  async mount(): Promise<void> {
    await this.app.init({
      resizeTo: this.host,
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
      // The canvas tone and dot grid are CSS on the host (paintBackground).
      backgroundAlpha: 0,
      // Drawn on demand (requestFrame), not on every frame while idle.
      autoStart: false,
    });
    if (this.destroyed) {
      this.app.destroy(true, { children: true });
      return;
    }
    this.ready = true;
    // A restored GL context starts out blank: drawn again.
    this.app.renderer.runners.contextChange.add({ contextChange: () => this.requestFrame() });
    const canvas = this.app.canvas;
    canvas.style.display = "block";
    canvas.style.touchAction = "none";
    this.host.appendChild(canvas);

    this.world.addChild(this.shapeLayer, this.preview.root);
    this.frameLabels.addChildAt(this.frameLabelChip, 0);
    this.sizeChip.addChild(this.sizeChipBg, this.sizeChipText);
    this.groupChip.addChild(this.groupChipBg, this.groupChipText);
    this.groupChip.visible = false;
    this.diagramTag.addChild(this.diagramTagBg, this.diagramTagIcon, this.diagramTagText);
    this.diagramTag.visible = false;
    {
      const text = new Text({
        text: "Клик — такой же блок рядом · тяните — связь",
        style: new TextStyle({ fontFamily: FONT_STACKS.sans, fontSize: 12, fill: 0xfdfaf8 }),
      });
      text.resolution = window.devicePixelRatio || 1;
      text.position.set(9, (26 - text.height) / 2);
      const bg = new Graphics().roundRect(0, 0, text.width + 18, 26, 7).fill({ color: 0xffffff });
      bg.tint = this.surface.hint;
      this.hintPills.push(bg);
      this.plusHint.addChild(bg, text);
      this.plusHint.visible = false;
    }
    {
      const text = new Text({
        text: "Добавить порт",
        style: new TextStyle({ fontFamily: FONT_STACKS.sans, fontSize: 11.5, fill: 0xfdfaf8 }),
      });
      text.resolution = window.devicePixelRatio || 1;
      text.position.set(8, (24 - text.height) / 2);
      const bg = new Graphics().roundRect(0, 0, text.width + 16, 24, 6).fill({ color: 0xffffff });
      bg.tint = this.surface.hint;
      this.hintPills.push(bg);
      this.addPortHint.addChild(bg, text);
      this.addPortHint.visible = false;
    }
    this.hoverChipText.resolution = window.devicePixelRatio || 1;
    this.hoverChipText.position.set(8, 4);
    this.hoverChipBg.tint = this.surface.hint;
    this.hintPills.push(this.hoverChipBg);
    this.hoverChip.addChild(this.hoverChipBg, this.hoverChipText);
    this.hoverChip.visible = false;
    this.app.stage.addChild(
      this.world,
      this.frameLabels,
      this.overlay,
      this.guideChips,
      this.plusHint,
      this.hoverChip,
      this.addPortHint,
      this.wrapTag,
      this.sizeChip,
      this.groupChip,
      this.diagramTag,
      this.cursorLayer,
    );

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerleave", this.onPointerLeave);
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
    // Both run after each transaction: observed before the history is made,
    // the nodes are fresh when it announces a new step.
    this.stopObserving = observeNodes(this.doc, (transaction) => {
      // What the change touched, in the tree before it too (container.ts
      // layoutsTouched): only those layouts are settled.
      const before = this.tree;
      const changed = this.owns(transaction) ? changedNodeIds(this.doc, transaction) : null;
      this.reader.forget(transaction);
      // Only my own changes size diagrams, callouts and step lists again:
      // opening a page, or another client's change, writes nothing.
      if (transaction.local) {
        for (const id of changedNodeIds(this.doc, transaction)) this.fitDue.add(id);
      }
      this.sync();
      if (changed) {
        for (const id of layoutsTouched(this.nodes, this.tree, changed, before)) {
          this.unsettled.add(id);
        }
        if (this.interaction.kind !== "move") this.settleLayouts();
      }
    });
    this.history = new History(this.doc, {
      onChange: () => this.emit(),
      getSelection: () => this.selectedIds,
      setSelection: (ids) => {
        const alive = new Set(this.nodes.map((node) => node.id));
        this.selectedIds = ids.filter((id) => alive.has(id));
        this.render();
        this.emit();
      },
    });
    this.sync();
    this.emit();

    // Labels are rasterized on a canvas, which neither waits for nor triggers
    // web font loading: load the faces (Latin and Cyrillic subsets), then
    // redraw with the real metrics.
    void loadCanvasFonts(document.fonts).then(() => this.redrawAll());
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

  // Draws the canvas in the next animation frame (once, however many
  // changes come before it).
  private requestFrame(): void {
    if (this.frameRequest || !this.ready || this.destroyed) {
      return;
    }
    this.frameRequest = requestAnimationFrame(() => {
      if (this.destroyed) {
        return;
      }
      if (this.resized) {
        this.resized = false;
        this.app.renderer.resize(this.host.clientWidth, this.host.clientHeight);
        this.render(); // part of this frame (it is still pending)
      }
      this.frameRequest = 0;
      this.app.render();
      for (const listener of this.frameListeners) {
        listener();
      }
    });
  }

  // Calls `listener` after each frame drawn (the camera or the content may
  // have moved): overlays on the canvas follow it without polling.
  onFrame(listener: () => void): () => void {
    this.frameListeners.add(listener);
    return () => {
      this.frameListeners.delete(listener);
    };
  }

  // Tells the page where the view is, once it has settled (redraws that do
  // not move it don't put that off).
  private scheduleCameraReport(): void {
    const { camera } = this;
    const same = (other: Camera | null) =>
      other !== null && other.x === camera.x && other.y === camera.y && other.zoom === camera.zoom;
    if (!this.options.onCamera || same(this.pendingCamera ?? this.reportedCamera)) {
      return;
    }
    this.pendingCamera = { ...camera };
    window.clearTimeout(this.cameraTimer);
    this.cameraTimer = window.setTimeout(() => this.reportCamera(), 300);
  }

  private reportCamera(): void {
    window.clearTimeout(this.cameraTimer);
    this.cameraTimer = 0;
    this.pendingCamera = null;
    this.reportedCamera = { ...this.camera };
    this.options.onCamera?.(this.reportedCamera);
  }

  // Once: a second call finds nothing left to free.
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    if (this.cameraTimer) {
      this.reportCamera();
    }
    this.destroyed = true;
    if (this.plusTimer) clearTimeout(this.plusTimer);
    if (this.textResTimer) {
      clearTimeout(this.textResTimer);
    }
    this.evictRequest?.cancel();
    this.evictRequest = null;
    cancelAnimationFrame(this.frameRequest);
    this.frameListeners.clear();
    this.setAwareness(null, null);
    this.images?.destroy();
    this.stopObserving?.();
    this.resizeObserver.disconnect();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    document.removeEventListener("copy", this.onCopy);
    document.removeEventListener("cut", this.onCut);
    document.removeEventListener("paste", this.onPaste);
    document.fonts.removeEventListener("loadingdone", this.redrawAll);
    // A field still being edited goes without finishing (its blur, fired by
    // the removal, finds nothing to finish), so the rest is freed too.
    this.dropEditingField();
    this.history?.destroy();
    for (const view of this.shapes.values()) {
      view.destroy();
    }
    this.shapes.clear();
    this.hiddenViews.clear();
    if (this.ready) {
      this.app.destroy(true, { children: true });
    }
    // Shared with other editors: only what none of them draws.
    freeUnusedGradients();
  }

  // --- public controls (toolbar) ---

  // `kind`: the library shape the shape tool draws.
  setTool(tool: Tool, kind?: ShapeKind): void {
    if (this.locked && tool !== "select") {
      return;
    }
    // Another tool picked inside a diagram (the toolbar's «Фрейм» there):
    // the diagram is left first, then the tool is armed on the page.
    if (this.diagramEditing && tool !== "select" && tool !== "sticker") this.exitDiagram();
    this.tool = tool;
    if (kind) {
      this.shapeKind = kind;
    }
    // A sticker can be put on a diagram being edited (it stays in its mode
    // until the sticker is placed); any other tool leaves it.
    if (tool !== "select" && !(tool === "sticker" && this.diagramEditing)) {
      this.selectedIds = [];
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
      this.selectedIds = [];
      this.cancelInteraction();
    }
    this.render();
    this.emit();
  }

  // Writes the agent's edits into the page (one undo step for an answer:
  // `newStep` for its first block, later blocks join it) and outlines what
  // they added or changed in green until the next action (src/agent/
  // agent-marks.ts: its new frames labelled meanwhile). Null for viewers.
  applyAgentEdits(write: AgentWriter, newStep: boolean): AgentWriteResult | null {
    if (this.options.readOnly || !this.history) return null;
    if (newStep) this.history.step();
    const result = write(this.doc);
    this.marks.apply(result.records);
    this.render();
    this.emit();
    return result;
  }

  // Undoes some of the agent's edits (from their records) as a new undo step;
  // what others changed since stays (src/agent/edits.ts). Null for viewers.
  rollbackAgentEdits(records: readonly EditRecord[]): RollbackResult | null {
    if (this.options.readOnly || !this.history) return null;
    if (records.length === 0) return { reverted: [], conflicts: [], left: [] };
    this.history.step();
    const result = rollbackEdits(this.doc, records);
    this.marks.forget(records);
    this.render();
    this.emit();
    return result;
  }

  // The agent's last edits outlined again (its new frames labelled again)
  // and brought into view.
  showAgentEdits(ids: readonly string[]): void {
    const alive = new Set(this.nodes.map((node) => node.id));
    const present = ids.filter((id) => alive.has(id));
    this.marks.show(present);
    this.reveal(present);
    this.render();
    this.emit();
  }

  // The green outlines (and the agent's frame labels) go away at the next
  // action on the canvas.
  private clearAgentMarks(): void {
    if (!this.marks.clear()) return;
    this.render();
    this.emit();
  }

  // Brings a world box into the part of the canvas not covered (screen px
  // from each edge, e.g. the agent's window), zooming out if it does not fit.
  revealBox(
    box: Box,
    cover: { left?: number; right?: number; top?: number; bottom?: number },
  ): void {
    const { width, height } = this.host.getBoundingClientRect();
    const margin = 32;
    const area = {
      x: (cover.left ?? 0) + margin,
      y: (cover.top ?? 0) + margin,
      width: width - (cover.left ?? 0) - (cover.right ?? 0) - 2 * margin,
      height: height - (cover.top ?? 0) - (cover.bottom ?? 0) - 2 * margin,
    };
    if (area.width < 80 || area.height < 80) return;
    const screen = this.screenBox(box);
    const inside =
      screen.x >= area.x &&
      screen.y >= area.y &&
      screen.x + screen.width <= area.x + area.width &&
      screen.y + screen.height <= area.y + area.height;
    if (inside) return;
    const zoom = Math.min(
      this.camera.zoom,
      area.width / Math.max(1, box.width),
      area.height / Math.max(1, box.height),
    );
    this.camera = {
      zoom,
      x: area.x + area.width / 2 - (box.x + box.width / 2) * zoom,
      y: area.y + area.height / 2 - (box.y + box.height / 2) * zoom,
    };
    this.render();
    this.emit();
  }

  private get locked(): boolean {
    return this.options.readOnly;
  }

  // The UI theme: the desk follows it (surface.ts), sheets keep their print
  // colours, what lies on the dark desk outside them takes dark ones
  // (desk.ts).
  setDark(dark: boolean): void {
    this.options = { ...this.options, dark };
    for (const pill of this.hintPills) pill.tint = this.surface.hint;
    this.render();
  }

  private get surface(): DocumentSurface {
    return documentSurface(this.options.dark);
  }

  // A frame's selection outline (1px outside it) follows its rounding.
  private get frameOutlineRadius(): number {
    return FRAME_RADIUS * this.camera.zoom + 1;
  }

  // Selection and handles: violet that reads on the paper, on screen only.
  private get ring(): number {
    return this.surface.ring;
  }

  // The canvas tone and a dot grid that pans and zooms with the camera (every
  // 32 world px, coarser when zoomed out so dots stay 16+ screen px apart).
  // CSS behind the transparent canvas: never part of an export.
  private paintBackground(): void {
    const { canvas, dot } = this.surface;
    let spacing = GRID * 2 * this.camera.zoom;
    while (spacing < 16) {
      spacing *= 2;
    }
    const x = (((this.camera.x % spacing) + spacing) % spacing) - spacing / 2;
    const y = (((this.camera.y % spacing) + spacing) % spacing) - spacing / 2;
    // «Фон» (canvas-prefs.ts): dots, a line grid through the same points, or
    // the bare canvas.
    const { background } = this.canvasPrefs;
    const image =
      background === "dots"
        ? `radial-gradient(${dot} 1px, transparent 1.2px)`
        : background === "grid"
          ? `linear-gradient(to right, ${GRID_LINE} 1px, transparent 1px), linear-gradient(to bottom, ${GRID_LINE} 1px, transparent 1px)`
          : "none";
    // Lines pass through where the dots are (their centres).
    const [gx, gy] = background === "grid" ? [x + spacing / 2, y + spacing / 2] : [x, y];
    const css = [toCss(canvas), image, `${spacing}px ${spacing}px`, `${gx}px ${gy}px`].join("|");
    if (css === this.backgroundCss) {
      return;
    }
    this.backgroundCss = css;
    Object.assign(this.host.style, {
      backgroundColor: toCss(canvas),
      backgroundImage: image,
      backgroundSize: `${spacing}px ${spacing}px`,
      backgroundPosition: `${gx}px ${gy}px`,
    });
  }

  zoomBy(factor: number): void {
    const { width, height } = this.host.getBoundingClientRect();
    this.camera = zoomAt(this.camera, { x: width / 2, y: height / 2 }, factor);
    this.refreshHover();
    this.render();
    this.emit();
  }

  resetZoom(): void {
    this.zoomBy(1 / this.camera.zoom);
  }

  // Selects nodes picked elsewhere (the page outline) and brings them into
  // view; read-only viewers only get them shown.
  selectIds(ids: readonly string[]): void {
    const alive = new Set(this.nodes.map((node) => node.id));
    const picked = ids.filter((id) => alive.has(id));
    this.sheetPart = null;
    if (!this.locked) {
      this.tool = "select";
      // The diagram being edited, picked as a whole: nothing picked in it.
      if (picked.length === 1 && picked[0] === this.diagramEditing) {
        this.selectedSeq = null;
        this.selectedMind = null;
        this.selectedEr = null;
      }
      this.selectedIds = picked;
      // Inside the groups they share, so exactly these nodes are selected.
      const chains = picked.flatMap((id) => {
        const node = this.nodes.find((candidate) => candidate.id === id);
        return node ? [chainOf(node).map((ref) => ref.id)] : [];
      });
      const first = chains[0] ?? [];
      let depth = 0;
      while (depth < first.length && chains.every((chain) => chain[depth] === first[depth])) {
        depth++;
      }
      this.context = first.slice(0, depth);
    }
    this.reveal(picked);
    this.render();
    this.emit();
  }

  // Selects group `id` as a whole (the sidebar's outline).
  selectGroup(id: string): void {
    const members = groupMembers(this.nodes, id).map((node) => node.id);
    if (members.length === 0) {
      return;
    }
    if (!this.locked) {
      this.tool = "select";
      this.context = groupPath(this.nodes, id);
      this.selectedIds = members;
    }
    this.reveal(members);
    this.render();
    this.emit();
  }

  // Groups the selection (⌘G): a new group right below the entered groups,
  // its members brought together in the z-order. False (with a notice) when
  // the selected nodes are in different frames.
  groupSelection(): boolean {
    if (this.selectedIds.length === 0 || this.locked) {
      return false;
    }
    const ids = outermost(this.tree, this.selectedIds);
    const parents = new Set(ids.map((id) => this.tree.parent.get(id) ?? null));
    if (parents.size > 1) {
      this.options.onNotice?.("Сгруппировать можно только элементы одного фрейма");
      return false;
    }
    const nodes = this.nodes.filter((node) => ids.includes(node.id));
    if (!nodes.every((node) => inContext(chainOf(node), this.context))) {
      this.context = [];
    }
    const chains = chainsAfterGrouping(this.nodes, ids, this.context, {
      id: crypto.randomUUID(),
      name: nextGroupName(this.nodes),
    });
    if (chains.size === 0) {
      return false;
    }
    this.history?.step();
    this.doc.transact(() => {
      for (const [id, groups] of chains) {
        updateNode(this.doc, id, { groups });
      }
      setOrder(
        this.doc,
        gatheredOrder(
          this.nodes.map((node) => node.id),
          new Set(chains.keys()),
        ),
      );
    });
    this.selectedIds = [...chains.keys()];
    this.render();
    this.emit();
    return true;
  }

  // Takes the selected groups apart (⇧⌘G); their members stay selected.
  ungroupSelection(): boolean {
    const groups = selectedUnits(this.nodes, this.selectedIds, this.context).filter(
      (unit) => unit.group,
    );
    if (groups.length === 0 || this.locked) {
      return false;
    }
    this.history?.step();
    this.doc.transact(() => {
      for (const group of groups) {
        for (const [id, chain] of chainsAfterUngrouping(this.nodes, group.id)) {
          updateNode(this.doc, id, { groups: chain });
        }
      }
    });
    this.render();
    this.emit();
    return true;
  }

  renameGroup(id: string, name: string): void {
    const trimmed = name.trim().slice(0, MAX_GROUP_NAME);
    if (!trimmed || this.locked) {
      return;
    }
    this.history?.step(`group-name:${id}`);
    this.doc.transact(() => {
      for (const [nodeId, chain] of chainsAfterRenaming(this.nodes, id, trimmed)) {
        updateNode(this.doc, nodeId, { groups: chain });
      }
    });
  }

  // The address of the link under a world point (topmost block first).
  private linkAt(world: Point): string | null {
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const links = this.shapes.get((this.nodes[i] as StyledNode).id)?.links ?? [];
      for (const { box, href } of links) {
        if (
          world.x >= box.x &&
          world.x <= box.x + box.width &&
          world.y >= box.y &&
          world.y <= box.y + box.height
        ) {
          return href;
        }
      }
    }
    return null;
  }

  // The ids a click on `node` selects: its group's members (the outermost
  // group below the entered ones), or the node itself. A node outside the
  // entered groups leaves them.
  private unitFor(node: StyledNode): string[] {
    if (!inContext(chainOf(node), this.context)) {
      this.context = [];
    }
    return unitIds(this.nodes, node, this.context);
  }

  // Frames on the page itself, in z-order, with their names.
  topFrames(): { id: string; name: string }[] {
    return this.nodes
      .filter((node) => node.type === "frame" && !this.tree.parent.has(node.id))
      .map((node) => ({ id: node.id, name: node.text.trim().split("\n")[0] || "Фрейм" }));
  }

  // The frame when `ids` (the selection by default) is exactly one frame: a
  // PNG export then shows its content only and is named after it.
  soleFrame(ids: readonly string[] = this.selectedIds): { id: string; name: string } | null {
    const node = ids.length === 1 ? this.nodes.find((candidate) => candidate.id === ids[0]) : null;
    return node?.type === "frame"
      ? { id: node.id, name: node.text.trim().split("\n")[0] || "Фрейм" }
      : null;
  }

  hasNode(id: string): boolean {
    return this.ready && this.nodes.some((node) => node.id === id);
  }

  // Fits the nodes to the view (zooming in no further than 100%): opening a
  // page on a frame picked on the project card.
  focus(ids: readonly string[]): void {
    this.reveal(ids, true);
    this.render();
    this.emit();
  }

  // Pans (and zooms out if needed) so the nodes are in view; nothing moves
  // when they already are, unless `fit`.
  reveal(ids: readonly string[], fit = false): void {
    const box = unionBounds(
      this.nodes.filter((node) => ids.includes(node.id)).map((node) => nodeBounds(node)),
    );
    if (!box) {
      return;
    }
    const { width, height } = this.host.getBoundingClientRect();
    const margin = 48;
    const topLeft = worldToScreen(this.camera, { x: box.x, y: box.y });
    const inView =
      topLeft.x >= margin &&
      topLeft.y >= margin &&
      topLeft.x + box.width * this.camera.zoom <= width - margin &&
      topLeft.y + box.height * this.camera.zoom <= height - margin;
    if (inView && !fit) {
      return;
    }
    const zoom = Math.min(
      fit ? 1 : this.camera.zoom,
      (width - 2 * margin) / Math.max(1, box.width),
      (height - 2 * margin) / Math.max(1, box.height),
    );
    this.camera = {
      zoom,
      x: width / 2 - (box.x + box.width / 2) * zoom,
      y: height / 2 - (box.y + box.height / 2) * zoom,
    };
  }

  // Shares my cursor on this page and shows the others'. Read-only viewers
  // take part too (awareness is not a document change).
  setAwareness(awareness: Awareness | null, me: CursorUser | null): void {
    if (this.awareness) {
      this.awareness.off("change", this.awarenessChanged);
      this.awareness.setLocalStateField("cursor", null);
      this.awareness.setLocalStateField("editingDiagram", null);
      if (this.awareness !== awareness) this.awareness.setLocalStateField("agent", null);
    }
    cancelAnimationFrame(this.cursorFrame);
    this.awareness = awareness;
    this.me = me;
    if (awareness && me) {
      awareness.setLocalStateField("user", me);
      awareness.setLocalStateField("agent", this.myAgent);
      awareness.setLocalStateField("editingDiagram", this.diagramEditing);
      awareness.on("change", this.awarenessChanged);
    }
    this.renderCursors();
  }

  // Cursors draw themselves on every change; React hears only when what it
  // shows from awareness changed — who else edits the diagram I edit.
  private peersKey = "null";
  private readonly awarenessChanged = (): void => {
    this.renderCursors();
    const peers = this.diagramEditing
      ? diagramPeers(
          this.awareness?.getStates() ?? new Map(),
          this.diagramEditing,
          this.me?.id ?? null,
        )
      : null;
    const key = JSON.stringify(peers);
    if (key !== this.peersKey) {
      this.peersKey = key;
      this.emit();
    }
  };

  // Shares what my agent is working on (null: it is not), so others see it
  // and leave its area alone.
  setAgent(work: AgentPresence | null): void {
    const value = work && {
      ...work,
      area: work.area.slice(0, MAX_AGENT_AREA),
      box: work.box && {
        x: Math.round(work.box.x),
        y: Math.round(work.box.y),
        width: Math.round(work.box.width),
        height: Math.round(work.box.height),
      },
      cursor: work.cursor && { x: Math.round(work.cursor.x), y: Math.round(work.cursor.y) },
    };
    if (JSON.stringify(this.myAgent) === JSON.stringify(value)) return;
    this.myAgent = value;
    this.awareness?.setLocalStateField("agent", value);
    this.renderCursors();
  }

  // Whether another user's agent holds this element.
  private agentLocked(id: string): boolean {
    return this.agentLocks.has(id);
  }

  // Others' agents' areas: their frames with everything in them, and the
  // lines attached to any of it.
  private updateAgentLocks(): void {
    const area: string[] = [];
    for (const [clientId, state] of this.awareness?.getStates() ?? []) {
      if (clientId === this.awareness?.clientID) continue;
      const agent = parseAgent((state as Record<string, unknown>).agent);
      if (agent) area.push(...agent.area);
    }
    const locked = new Set(area);
    for (const id of descendants(this.tree, area)) locked.add(id);
    for (const node of this.nodes) {
      if (
        node.type === "line" &&
        [node.startBinding?.nodeId, node.endBinding?.nodeId].some((end) => end && locked.has(end))
      ) {
        locked.add(node.id);
      }
    }
    const key = [...locked].sort().join(",");
    if (key === this.agentLockKey) return;
    this.agentLockKey = key;
    this.agentLocks = locked;
    if (locked.size === 0) return;
    // What I had in hand there is let go.
    if (this.editingId && locked.has(this.editingId)) this.finishEditing();
    if (this.selectedIds.some((id) => locked.has(id))) {
      this.cancelInteraction();
      this.selectedIds = this.selectedIds.filter((id) => !locked.has(id));
      this.render();
      this.emit();
    }
  }

  // Throttled to a frame: the world point under my pointer, or null.
  private publishCursor(world: Point | null): void {
    if (!this.awareness) {
      return;
    }
    const first = this.pendingCursor === undefined;
    this.pendingCursor = world && { x: Math.round(world.x), y: Math.round(world.y) };
    if (first) {
      this.cursorFrame = requestAnimationFrame(() => {
        this.awareness?.setLocalStateField("cursor", this.pendingCursor ?? null);
        this.pendingCursor = undefined;
      });
    }
  }

  private readonly onPointerLeave = (): void => {
    this.pointerInside = false;
    this.publishCursor(null);
    if (this.plus || this.plusState.pending || this.pointerHover) {
      this.dropPlusHover();
      this.pointerHover = null;
      this.render();
    }
  };

  private readonly renderCursors = (): void => {
    if (!this.ready) {
      return;
    }
    const alive = new Set<number>();
    const states = this.awareness?.getStates() ?? new Map<number, Record<string, unknown>>();
    for (const [clientId, state] of states) {
      const cursor = state.cursor as Point | null | undefined;
      const user = state.user as CursorUser | undefined;
      if (
        clientId === this.awareness?.clientID ||
        !cursor ||
        !Number.isFinite(cursor.x) ||
        !Number.isFinite(cursor.y) ||
        !user ||
        typeof user.name !== "string" ||
        user.id === this.me?.id
      ) {
        continue;
      }
      alive.add(clientId);
      let view = this.cursorViews.get(clientId);
      if (!view) {
        view = { root: new Container(), shape: new Graphics(), text: new Text({ text: "" }) };
        view.root.addChild(view.shape, view.text);
        this.cursorLayer.addChild(view.root);
        this.cursorViews.set(clientId, view);
      }
      const color = /^#[0-9a-f]{6}$/i.test(user.color) ? user.color : "#57504b";
      if (view.text.text !== user.name || view.text.style.fill !== 0xffffff) {
        view.text.text = user.name;
        view.text.style = new TextStyle({
          fontFamily: FONT_STACKS.sans,
          fontSize: 11,
          fontWeight: "600",
          fill: 0xffffff,
        });
      }
      view.text.resolution = window.devicePixelRatio || 1;
      const chipX = 14;
      const chipY = 13;
      view.text.position.set(chipX + 7, chipY + (20 - view.text.height) / 2);
      view.shape
        .clear()
        .poly(CURSOR_PATH.map((v) => v * CURSOR_SCALE))
        .fill(color)
        .stroke({ width: 1.5, color: 0xffffff, join: "round" })
        .roundRect(chipX, chipY, view.text.width + 14, 20, 5)
        .fill(color);
      const p = worldToScreen(this.camera, cursor);
      view.root.position.set(Math.round(p.x - 3), Math.round(p.y - 2));
    }
    for (const [clientId, view] of this.cursorViews) {
      if (!alive.has(clientId)) {
        view.root.destroy({ children: true });
        this.cursorViews.delete(clientId);
      }
    }
    this.renderAgents(states);
    this.updateAgentLocks();
    this.requestFrame();
  };

  // Each agent at work: a dashed box round its area with «Агент · …» on a
  // chip above it, and its cursor.
  private renderAgents(states: Map<number, Record<string, unknown>>): void {
    const alive = new Set<number>();
    for (const [clientId, state] of states) {
      const agent = parseAgent(state.agent);
      if (!agent || (!agent.box && !agent.cursor)) continue;
      alive.add(clientId);
      let view = this.agentViews.get(clientId);
      if (!view) {
        const textStyle = new TextStyle({
          fontFamily: FONT_STACKS.sans,
          fontSize: 11,
          fontWeight: "600",
          fill: 0xffffff,
        });
        view = {
          root: new Container(),
          frame: new Graphics(),
          chip: new Graphics(),
          text: new Text({ text: "", style: textStyle }),
          cursor: {
            root: new Container(),
            shape: new Graphics(),
            text: new Text({ text: "Агент", style: textStyle }),
          },
        };
        view.cursor.root.addChild(view.cursor.shape, view.cursor.text);
        view.root.addChild(view.frame, view.chip, view.text, view.cursor.root);
        this.cursorLayer.addChildAt(view.root, 0);
        this.agentViews.set(clientId, view);
      }
      const resolution = window.devicePixelRatio || 1;
      view.frame.clear();
      view.chip.clear();
      view.text.visible = agent.box !== null;
      if (agent.box) {
        const b = this.screenBox(agent.box);
        const pad = 8;
        const corners = [
          { x: b.x - pad, y: b.y - pad },
          { x: b.x + b.width + pad, y: b.y - pad },
          { x: b.x + b.width + pad, y: b.y + b.height + pad },
          { x: b.x - pad, y: b.y + b.height + pad },
        ];
        view.frame
          .roundRect(b.x - pad, b.y - pad, b.width + 2 * pad, b.height + 2 * pad, 9)
          .fill({ color: this.ring, alpha: 0.04 });
        const outline = { points: roundedPolygon(corners, 9), closed: true };
        for (const dash of dashSegments(outline, [5, 4])) {
          view.frame.poly(
            dash.flatMap((p) => [p.x, p.y]),
            false,
          );
        }
        view.frame.stroke({ width: 1.5, color: this.ring });
        const label = `✦ Агент · ${agent.label}`;
        if (view.text.text !== label) view.text.text = label;
        view.text.resolution = resolution;
        // Above a top-level frame's name when the box starts at that frame.
        const named = this.nodes.some(
          (node) =>
            node.type === "frame" &&
            !this.tree.parent.has(node.id) &&
            Math.abs(node.y - (agent.box as Box).y) < 1,
        );
        const chipX = Math.round(b.x - pad);
        const chipY = Math.round(b.y - pad - 24 - (named ? FRAME_LABEL_SIZE + FRAME_LABEL_GAP : 0));
        view.chip.roundRect(chipX, chipY, view.text.width + 14, 20, 5).fill(this.ring);
        view.text.position.set(chipX + 7, chipY + (20 - view.text.height) / 2);
      }
      const cursor = view.cursor;
      cursor.root.visible = agent.cursor !== null;
      if (agent.cursor) {
        cursor.text.resolution = resolution;
        cursor.text.position.set(21, 13 + (20 - cursor.text.height) / 2);
        cursor.shape
          .clear()
          .poly(CURSOR_PATH.map((v) => v * CURSOR_SCALE))
          .fill(this.ring)
          .stroke({ width: 1.5, color: 0xffffff, join: "round" })
          .roundRect(14, 13, cursor.text.width + 14, 20, 5)
          .fill(this.ring);
        const p = worldToScreen(this.camera, agent.cursor);
        cursor.root.position.set(Math.round(p.x - 3), Math.round(p.y - 2));
      }
    }
    for (const [clientId, view] of this.agentViews) {
      if (!alive.has(clientId)) {
        view.root.destroy({ children: true });
        this.agentViews.delete(clientId);
      }
    }
  }

  setHover(id: string | null): void {
    if (this.hoverId !== id) {
      this.hoverId = id;
      this.render();
    }
  }

  setDefaultStyle(style: NodeStyle): void {
    this.options = { ...this.options, defaultStyle: style };
    this.render();
  }

  // Applies style changes to every selected node (the panel also updates the
  // defaults, so the next node is drawn the same way).
  applyStyle(patch: Partial<NodeStyle>): void {
    if (this.selectedIds.length === 0 || this.locked) {
      return;
    }
    // Repeated changes of the same properties on the same selection (a slider
    // drag, clicking through colors) are one undo step.
    this.history?.step(`style:${Object.keys(patch).sort()}:${this.selectedIds}`);
    this.doc.transact(() => {
      for (const id of this.selectedIds) {
        updateNodeStyle(this.doc, id, patch);
      }
    });
  }

  // Copies the selection next to itself and selects the copies (⌘/Ctrl+D).
  // Frames go to the nearest free spot to the right or below (shown if that
  // is out of view); other nodes a grid step down-right.
  duplicateSelection(): void {
    const nodes = this.withContent(this.selectedIds);
    if (nodes.length === 0 || this.locked) {
      return;
    }
    const frame = nodes.find((node) => node.type === "frame" && this.selectedIds.includes(node.id));
    if (!frame) {
      this.addCopies(placeCopies(nodes, this.visibleWorld(), 1));
      return;
    }
    // In the way: what sits on the same level (inside the same frame, or on
    // the page), lines left out.
    const level = this.tree.parent.get(frame.id);
    const copied = new Set(nodes.map((node) => node.id));
    const obstacles = this.nodes
      .filter(
        (node) =>
          node.type !== "line" && !copied.has(node.id) && this.tree.parent.get(node.id) === level,
      )
      .map(nodeBounds);
    this.addCopies(placeBeside(nodes, obstacles));
    this.reveal(this.selectedIds);
    this.render();
    this.emit();
  }

  // Deleting what other frames refer to asks first (`deleteUsed`):
  // «local» makes the references local copies and leaves links to deleted
  // sheets broken, «everywhere» deletes the references too and drops the
  // links.
  deleteSelection(mode?: "local" | "everywhere"): void {
    if (this.selectedIds.length === 0 || this.locked) {
      return;
    }
    // A frame goes with everything in it.
    const deleted = new Set(this.withContent(this.selectedIds, true).map((node) => node.id));
    const referrers = referrersOf(this.nodes, this.tree, deleted, this.pageId || null);
    if (referrers.length > 0 && !mode) {
      this.deleteUsed = {
        names: outermost(this.tree, this.selectedIds).flatMap((id) => {
          const node = this.nodes.find((candidate) => candidate.id === id);
          return node ? [layerName(node)] : [];
        }),
        referrers,
      };
      this.emit();
      return;
    }
    this.deleteUsed = null;
    this.history?.step();
    const detached = detachReferrers(this.nodes, referrers, mode ?? "local");
    this.doc.transact(() => {
      for (const [id, fields] of detached.writes) {
        writeNodeFields(this.doc, id, fields);
      }
      for (const id of detached.deleted) {
        deleted.add(id);
      }
      // Lines attached to a deleted shape go with it.
      for (const line of linesBoundTo(this.nodes, deleted)) {
        deleted.add(line.id);
      }
      // (Bundles left with one link are taken apart with them.)
      deleteNodes(this.doc, deleted);
    });
    this.selectedIds = [];
    this.render();
    this.emit();
  }

  // The selection as units that move as one (a group, a frame with its
  // content); lines outside groups left out — attached ends follow their shapes.
  private layoutUnits(): { box: Box; nodes: StyledNode[] }[] {
    const top = new Set(outermost(this.tree, this.selectedIds));
    return selectedUnits(this.nodes, [...top], this.context).flatMap((unit) => {
      const members = unit.group
        ? groupMembers(this.nodes, unit.id).filter((node) => top.has(node.id))
        : this.nodes.filter(
            (node) => node.id === unit.id && node.type !== "line" && node.type !== "sticker",
          );
      const box = unionBounds(members.map(nodeBounds));
      return box && members.length > 0
        ? [
            {
              box,
              nodes: this.withContent(
                members.map((node) => node.id),
                true,
              ),
            },
          ]
        : [];
    });
  }

  private moveUnits(units: { nodes: StyledNode[] }[], deltas: Point[]): void {
    if (deltas.every((d) => d.x === 0 && d.y === 0)) {
      return;
    }
    this.history?.step();
    this.doc.transact(() => {
      units.forEach((unit, i) => {
        const d = deltas[i] as Point;
        if (d.x === 0 && d.y === 0) return;
        for (const node of unit.nodes) {
          updateNode(
            this.doc,
            node.id,
            positionOf(translateNode(node, d.x, d.y), { x: d.x !== 0, y: d.y !== 0 }),
          );
        }
      });
    });
  }

  // Lines the selected shapes up on an edge or centre line of the box round them.
  alignSelection(op: AlignOp): void {
    const units = this.layoutUnits();
    if (units.length > 1 && !this.locked) {
      this.moveUnits(
        units,
        alignDeltas(
          units.map((unit) => unit.box),
          op,
        ),
      );
    }
  }

  // Evens the gaps between the selected shapes along an axis.
  distributeSelection(axis: "x" | "y"): void {
    const units = this.layoutUnits();
    if (units.length > 2 && !this.locked) {
      this.moveUnits(
        units,
        distributeDeltas(
          units.map((unit) => unit.box),
          axis,
        ),
      );
    }
  }

  // Z-order of the selection (front, forward, backward, back).
  arrangeSelection(op: ArrangeOp): void {
    if (this.selectedIds.length === 0 || this.locked) {
      return;
    }
    const next = arrange(this.nodes, new Set(this.selectedIds), op);
    if (next.some((id, index) => id !== this.nodes[index]?.id)) {
      this.history?.step();
      setOrder(this.doc, next);
    }
  }

  undo(): void {
    this.travel("undo");
  }

  redo(): void {
    this.travel("redo");
  }

  private travel(direction: "undo" | "redo"): void {
    if (this.locked || !this.history) {
      return;
    }
    this.finishEditing();
    this.cancelInteraction();
    if (direction === "undo") {
      this.history.undo();
    } else {
      this.history.redo();
    }
  }

  // Puts the selected lines back under automatic control: ends re-attached
  // (a detached end to the shape it lies on or next to), sides automatic,
  // hand order on sides, manual bends and placed runs dropped. The label
  // stays where it is.
  resetConnectors(): void {
    const lines = this.selectedNodes().filter((node): node is StyledLine => node.type === "line");
    if (lines.length === 0 || this.locked) {
      return;
    }
    const reattach = (binding: Binding | null | undefined, end: Point, other?: string) => {
      if (binding && this.shapeById(binding.nodeId)) {
        return { nodeId: binding.nodeId, side: null };
      }
      const shape = this.shapeNear(end, other);
      return shape ? { nodeId: shape.id, side: null } : null;
    };
    this.history?.step();
    this.doc.transact(() => {
      for (const line of lines) {
        const startBinding = reattach(line.startBinding, { x: line.x1, y: line.y1 });
        const endBinding = reattach(
          line.endBinding,
          { x: line.x2, y: line.y2 },
          startBinding?.nodeId,
        );
        updateNode(this.doc, line.id, { startBinding, endBinding, points: [], channels: null });
      }
    });
  }

  // The topmost shape whose box (grown by a few px) holds `point`.
  private shapeNear(point: Point, exclude?: string): StyledShape | undefined {
    const reach = ANCHOR_REACH;
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const node = this.nodes[i] as StyledNode;
      if (node.type === "line" || node.id === exclude) {
        continue;
      }
      const b = nodeBounds(node);
      if (
        point.x >= b.x - reach &&
        point.x <= b.x + b.width + reach &&
        point.y >= b.y - reach &&
        point.y <= b.y + b.height + reach
      ) {
        return node;
      }
    }
    return undefined;
  }

  // A PNG of the selection (everything when nothing is selected), as printed:
  // light theme on a transparent background, cropped to what is drawn, line
  // gaps only where exported lines cross, at `scale` px per world px (less
  // when the longest side would pass EXPORT_MAX_SIDE; export-size.ts). Null
  // when there is nothing to export.
  // `ids`: these nodes instead of the selection (the project's PNG archive).
  // A single frame gives its content only: no fill, border or shadow of its
  // own, cropped to the content (still cut at its edge when it clips).
  async exportPng(
    ids?: readonly string[],
    stickers = false,
    scale: number = DEFAULT_EXPORT_SCALE,
  ): Promise<Blob | null> {
    // Labels rasterized at the scale, so they stay crisp in print.
    const scene = await this.exportScene(ids, stickers, scale);
    if (!scene) {
      return null;
    }
    try {
      const out = exportOutput(scene.bounds, scale);
      // Read back without stalling the page while the GPU draws (readback.ts).
      const canvas = await extractCanvas(this.app.renderer, {
        target: scene.layer,
        frame: new Rectangle(out.frame.x, out.frame.y, out.frame.width, out.frame.height),
        resolution: out.resolution,
        clearColor: [0, 0, 0, 0], // transparent
        antialias: true,
      });
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      // Its pixels freed now, not whenever it is collected.
      canvas.width = 0;
      canvas.height = 0;
      return blob;
    } finally {
      scene.dispose();
    }
  }

  // What exportPng would draw (world px), for its size at a scale before
  // saving (export-size.ts `exportOutput`); null when there is nothing.
  async exportBounds(ids?: readonly string[], stickers = false): Promise<Box | null> {
    const scene = await this.exportScene(ids, stickers, 1);
    if (!scene) {
      return null;
    }
    scene.dispose();
    return scene.bounds;
  }

  // The picture's nodes drawn off screen, and the bounds of what is drawn.
  private async exportScene(
    ids: readonly string[] | undefined,
    stickers: boolean,
    textResolution: number,
  ): Promise<{ layer: Container; bounds: Box; dispose(): void } | null> {
    if (!this.ready) {
      return null;
    }
    // A selected frame comes with its content; drawn as on the canvas.
    const picked = ids ?? this.selectedIds;
    const chosen =
      picked.length > 0
        ? new Set(this.withContent([...picked], true).map((node) => node.id))
        : null;
    // Stickers are working notes: printed only when asked (or `stickers`).
    const nodes = (chosen ? this.nodes.filter((node) => chosen.has(node.id)) : this.nodes).filter(
      (node) =>
        (node.type !== "sticker" || node.note?.print || stickers) &&
        (node.type !== "callout" || calloutPrinted(node.callout ?? parseCallout(null))),
    );
    // A bus's shared part is drawn once, as on the canvas: by its block, or
    // by its first link in the picture when the block is left out.
    const buses = new Map<string, Bundle>();
    const inPicture = new Set(nodes.map((node) => node.id));
    for (const bundle of this.bundles.bundles.values()) {
      const by = inPicture.has(bundle.block)
        ? bundle.block
        : bundle.members.find((id) => inPicture.has(id));
      if ((bundle.bus || bundle.label?.text) && by) buses.set(by, bundle);
    }
    const sheet = this.soleFrame(picked)?.id;
    // A lone frame shows nothing of its own, but its stamp and legend.
    const decor = (node: StyledNode | undefined) => !!node && !!this.sheetDraw(node, false);
    if (nodes.length === 0 || (sheet && nodes.length === 1 && !decor(nodes[0]))) {
      return null;
    }
    // Every icon loaded first, so none is missing from the picture.
    const icons = nodes.flatMap((node) =>
      node.type === "line"
        ? []
        : [
            ...(node.icons ?? []),
            ...(node.type === "sequence"
              ? this.namedSequence(node).participants.flatMap(
                  (participant) => participant.icons ?? [],
                )
              : []),
          ],
    );
    await Promise.all(icons.map((id) => this.images?.ready(id)));
    const gaps = lineGaps(crossingLines(nodes, this.bundles), crossingGroup(this.bundles));
    const ports = this.portDecor(nodes);
    const { marks: locks, draws: containerDraws } = this.containers;
    const layer = new Container();
    const views = new Map<string, NodeView>();
    for (const node of nodes) {
      const view = new NodeView();
      view.draw(node, false, {
        container: containerDraws.get(node.id),
        textResolution,
        gaps: gaps.get(node.id),
        locks: locks.get(node.id),
        ...(this.bundles.casing.has(node.id) && { casing: true }),
        ...this.busDraw(
          buses.get(node.id),
          gaps,
          this.bundleSurface(buses.get(node.id), false, resolveColor("paper", false), sheet),
        ),
        ...(node.type === "sequence" && {
          sequence: {
            names: this.seqNames(node),
            participants: this.namedSequence(node).participants,
            selection: null,
          },
        }),
        image: this.image,
        ...(node.type !== "line" &&
          node.ports?.length && {
            ports: { used: ports.used.get(node.id) ?? [], selected: null },
          }),
        ...(ports.tags.has(node.id) && { portTags: ports.tags.get(node.id) }),
        // Printed on paper: labels outside frames sit on white.
        surface:
          node.type === "line"
            ? this.surfaceOf(node, false, resolveColor("paper", false), sheet)
            : undefined,
        // The stamp and the legend print; the margins' band does not.
        sheet: this.sheetDraw(node, false),
      });
      if (node.id === sheet) {
        view.root.visible = false;
      }
      views.set(node.id, view);
    }
    // Frames as on the canvas: content in their (clipping) groups.
    const groups = new Map<string, FrameGroup>();
    placeViews(nodes, this.tree, views, layer, groups);
    const dispose = () => {
      for (const view of views.values()) {
        view.destroy();
      }
      for (const { group, mask, content } of groups.values()) {
        mask.destroy();
        content.destroy();
        group.destroy();
      }
      layer.destroy();
    };
    // What a clipping frame in the picture holds does not reach past it (the
    // left-out frame's content counts, cut at its edge below).
    const exported = new Set(nodes.map((node) => node.id));
    exported.delete(sheet ?? "");
    const clippedAway = (id: string) =>
      ancestors(this.tree, id).some((up) => {
        const frame = this.nodes.find((node) => node.id === up);
        return exported.has(up) && frame?.type === "frame" && frame.clip !== false;
      });
    const cut = nodes.find(
      (node) => node.id === sheet && node.type === "frame" && node.clip !== false,
    );
    // Tight round what is drawn (Pixi's own bounds would count the hidden,
    // empty labels sitting at the origin).
    const drawn = unionBounds(
      nodes.flatMap((node) => {
        if (clippedAway(node.id)) return [];
        const view = views.get(node.id);
        // A frame's stamp and legend count, the lone frame's too.
        const decor = view?.overlayBounds() ?? null;
        if (node.id === sheet) return decor ? [decor] : [];
        const own = view?.contentBounds() ?? null;
        return [own, decor].filter((box): box is Box => box !== null);
      }),
    );
    const bounds = drawn && cut ? intersectBox(drawn, nodeBounds(cut)) : drawn;
    if (!bounds) {
      dispose();
      return null;
    }
    return { layer, bounds, dispose };
  }

  // Whether the selected frames cut off their content.
  setClip(clip: boolean): void {
    const frames = this.selectedNodes().filter((node) => node.type === "frame");
    if (frames.length === 0 || this.locked) {
      return;
    }
    this.history?.step();
    this.doc.transact(() => {
      for (const frame of frames) {
        updateNode(this.doc, frame.id, { clip });
      }
    });
  }

  // --- legends ---

  private presets: readonly StylePreset[] = [];

  // The project's named styles (a legend lists the blocks that wear one).
  setPresets(presets: readonly StylePreset[]): void {
    this.presets = presets;
    this.render();
    this.emit();
  }

  // Every row a frame's legend offers.
  private gatherLegend(frameId: string): LegendRow[] {
    return gatherLegend(frameId, this.nodes, this.tree, this.presets);
  }

  // A step list's box follows what it shows (written once drawn, by
  // editors), growing downwards from where it was put.
  private fitStepList(node: StyledNode & ShapeNode, view: NodeView): void {
    const size = view.legendSize;
    if (!size || this.locked) return;
    if (Math.abs(size.width - node.width) < 1 && Math.abs(size.height - node.height) < 1) return;
    queueMicrotask(() => {
      if (this.nodes.some((other) => other.id === node.id)) {
        updateNode(this.doc, node.id, size);
      }
    });
  }

  // --- links between sheets ---

  private sheetHover: { pageId: string; frameId: string; x: number; y: number } | null = null;

  // The link to another sheet under a world point (topmost first).
  private sheetLinkAt(world: Point): SheetLink | null {
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const node = this.nodes[i] as StyledNode;
      const box = node.link ? this.shapes.get(node.id)?.sheetLinkBox : null;
      if (
        node.link &&
        box &&
        world.x >= box.x &&
        world.x <= box.x + box.width &&
        world.y >= box.y &&
        world.y <= box.y + box.height
      ) {
        return { page: node.link.page, frame: node.link.frame };
      }
    }
    return null;
  }

  private updateSheetHover(world: Point): void {
    const link = this.sheetLinkAt(world);
    let next: typeof this.sheetHover = null;
    if (link && this.sheets().some((ref) => ref.frameId === link.frame)) {
      const node = this.nodes.find(
        (candidate) =>
          candidate.link?.frame === link.frame && this.shapes.get(candidate.id)?.sheetLinkBox,
      );
      const box = node ? this.shapes.get(node.id)?.sheetLinkBox : null;
      if (box) {
        const at = worldToScreen(this.camera, { x: box.x, y: box.y + box.height });
        next = { pageId: link.page, frameId: link.frame, x: at.x, y: at.y };
      }
    }
    if (JSON.stringify(next) !== JSON.stringify(this.sheetHover)) {
      this.sheetHover = next;
      this.emit();
    }
  }

  // Opens a linked sheet: shown here when it is on this page, else the page
  // it is on is opened on it.
  private openSheet(link: SheetLink): void {
    if (link.page === this.pageId && this.nodes.some((node) => node.id === link.frame)) {
      this.focus([link.frame]);
      return;
    }
    this.options.onOpenSheet?.(link.page, link.frame);
  }

  // The selected line's or block's link (null: none). A line jumps at its
  // end unless told otherwise.
  setSheetLink(link: { frameId: string; end?: "start" | "end" } | null): void {
    const node = this.selectedNode();
    if (!node || this.locked) return;
    const sheet = link && this.sheets().find((ref) => ref.frameId === link.frameId);
    const value = sheet
      ? {
          page: sheet.pageId,
          frame: sheet.frameId,
          ...(node.type === "line" && { end: link?.end ?? node.link?.end ?? "end" }),
        }
      : null;
    this.history?.step("link");
    updateNode(this.doc, node.id, { link: value } as GeometryPatch);
  }

  // --- callouts ---

  // What a callout may point at: a block, or a data model (its «Заметка»).
  private calloutHost(id: string | undefined): (StyledNode & ShapeNode) | null {
    const node = id ? this.nodes.find((candidate) => candidate.id === id) : undefined;
    if (node?.type === "datamodel") return this.agentLocked(node.id) ? null : node;
    return node ? this.asBlock(node) : null;
  }

  private calloutTarget(node: StyledNode): { id: string; name: string } | null {
    const id = node.type === "callout" ? node.callout?.target : undefined;
    const target = this.calloutHost(id);
    return target ? { id: target.id, name: layerName(target) } : null;
  }

  // The leader from a callout's block to it (none for a footnote, or when
  // the block is gone).
  private leaderOf(node: StyledNode): { dot: Point; path: Point[] } | null {
    if (node.type !== "callout" || node.callout?.footnote) return null;
    const target = this.calloutHost(node.callout?.target);
    if (!target) return null;
    return leaderPath(nodeBounds(target), nodeBounds(node), (side) => sidePoint(target, side, 0.5));
  }

  // Footnote letters per sheet (top-level frame, or the page), in reading
  // order: each footnote's, and each block's.
  private footnoteLetters(): { byCallout: Map<string, string>; byBlock: Map<string, string[]> } {
    const byCallout = new Map<string, string>();
    const byBlock = new Map<string, string[]>();
    const sheets = new Map<string, (StyledNode & ShapeNode)[]>();
    for (const node of this.nodes) {
      if (node.type !== "callout" || !node.callout?.footnote) continue;
      const sheet = ancestors(this.tree, node.id).at(-1) ?? "";
      sheets.set(sheet, [...(sheets.get(sheet) ?? []), node]);
    }
    for (const list of sheets.values()) {
      list
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .forEach((node, index) => {
          const letter = footnoteLetter(index);
          byCallout.set(node.id, letter);
          const target = node.callout?.target;
          if (target) byBlock.set(target, [...(byBlock.get(target) ?? []), letter]);
        });
    }
    return { byCallout, byBlock };
  }

  // A callout's height follows its words (not while they are typed).
  private fitCallout(node: StyledNode & ShapeNode, view: NodeView): void {
    if (this.locked || this.editingId === node.id) return;
    const settings = node.callout ?? parseCallout(null);
    const height = calloutHeight(settings, view.labelRect?.height ?? CALLOUT_FONT * 1.4);
    if (Math.abs(height - node.height) < 1) return;
    queueMicrotask(() => {
      if (this.nodes.some((other) => other.id === node.id))
        updateNode(this.doc, node.id, { height });
    });
  }

  // A text's box follows its words (text-element.ts), after my changes: its
  // style, its words, its width pulled.
  private fitText(node: StyledNode & ShapeNode): void {
    if (this.locked) return;
    const size = textElementSize(node);
    if (!sizeChanged(node, size)) return;
    queueMicrotask(() => {
      if (this.nodes.some((other) => other.id === node.id)) updateNode(this.doc, node.id, size);
    });
  }

  // «Добавить выноску» for a block (or the data model's «Заметка»): a note to
  // its right, its words typed straight away.
  addCallout(blockId: string): void {
    const block = this.calloutHost(blockId);
    if (!block || this.locked) return;
    const id = crypto.randomUUID();
    const parent = this.tree.parent.get(block.id);
    this.history?.step();
    addNode(
      this.doc,
      {
        type: "callout",
        ...snapPoint({ x: block.x + block.width + 64, y: block.y - 32 }),
        width: 240,
        height: 56,
        ...(parent && { parent }),
        callout: { kind: "note", target: block.id },
        text: "",
      },
      id,
    );
    this.startEditing(id);
  }

  // The selected callout's kind, footnote mode, print or block changed.
  setCallout(patch: {
    kind?: CalloutKind;
    footnote?: boolean;
    print?: boolean;
    target?: null;
  }): void {
    const node = this.selectedNodes().find((candidate) => candidate.type === "callout");
    if (node?.type !== "callout" || this.locked) return;
    const next: CalloutSettings = { ...(node.callout ?? parseCallout(null)) };
    if (patch.kind) next.kind = patch.kind;
    if (patch.footnote !== undefined) {
      if (patch.footnote) next.footnote = true;
      else delete next.footnote;
    }
    if (patch.print !== undefined) next.print = patch.print;
    if (patch.target === null) delete next.target;
    this.history?.step(`callout:${Object.keys(patch).join(",")}`);
    updateNode(this.doc, node.id, { callout: next });
  }

  // --- edge bundles (bundle.ts: the model; bundle-doc.ts: the writes) ---

  private bundles: BundleResult = emptyBundles();
  // The nodes by id, and bundled links as they are without their bundle
  // (scene.ts), from the last derivation.
  private byId = new Map<string, StyledNode>();
  private unbundled = new Map<string, StyledNode>();
  // A line's end being dragged: the bundle it was in (left once it moves
  // off), the bundles as they were (a trunk to drop it back on).
  private bundleDrag: {
    lineId: string;
    handle: "start" | "end";
    block: string | null;
    snapshot: BundleResult;
    original: StyledLine;
    start: Point;
    moved: boolean;
  } | null = null;

  // The bundle selected whole; the bundle of the one selected link.
  private wholeBundle(): Bundle | null {
    return wholeBundle(this.bundles, this.selectedIds);
  }
  private linkBundle(): Bundle | null {
    return linkBundle(this.bundles, this.selectedIds);
  }

  // The bundle the panel's settings change: the one selected whole, the
  // selected link's, the selected block's.
  private bundleTarget(): Bundle | null {
    const single = this.selectedIds.length === 1 ? this.selectedIds[0] : undefined;
    return (
      this.wholeBundle() ??
      this.linkBundle() ??
      ((single && this.bundles.bundles.get(single)) || null)
    );
  }

  private bundleInfo(): Selection["bundle"] {
    return bundleSelection(this.bundles, this.selectedNodes(), this.byId);
  }

  // The links gathered at `block` (bundle-doc.ts) and the bundle selected
  // whole.
  private gather(block: string, lines: readonly string[], patch?: Partial<BundleSettings>): void {
    const node = this.byId.get(block);
    if (!node || node.type === "line" || this.locked) return;
    this.history?.step();
    gatherBundle(this.doc, block, lines, gatherSettings(this.bundles.bundles.get(block), patch));
    this.selectedIds = [...(this.bundles.bundles.get(block)?.members ?? lines)];
    this.render();
    this.emit();
  }

  // B, «Собрать в пучок»: the selected lines into the bundle at the block
  // they share — its settings kept (`patch`: what the mini bar or the menu
  // picked). Only lines the user picked are gathered, never a block's links
  // at once. No shared block: the reason, as a notice; false.
  gatherSelection(patch?: Partial<BundleSettings>): boolean {
    const nodes = this.selectedNodes();
    if (this.locked || nodes.length === 0 || nodes.some((node) => node.type !== "line")) {
      return false;
    }
    const target = gatherTarget(nodes, this.bundles.bundles, this.byId);
    if ("reason" in target) {
      this.options.onNotice?.(`Собрать в пучок нельзя: ${target.reason}`);
      return false;
    }
    this.gather(target.block, target.lines, patch);
    return true;
  }

  // The panel's and the menu's settings of the bundle in hand.
  setBundle(patch: Partial<BundleSettings>): void {
    const bundle = this.bundleTarget();
    if (!bundle || this.locked) return;
    this.history?.step(`bundle:${bundle.block}:${Object.keys(patch).sort()}`);
    const next = { ...bundle.settings, ...patch };
    // No words: no field (the panel's «Подпись» emptied).
    if (!next.label?.trim()) delete next.label;
    updateBundle(this.doc, bundle.block, next);
  }

  // «Разобрать пучок»: each link takes its own route again (one undo step).
  dissolveBundle(): void {
    const bundle = this.bundleTarget();
    if (!bundle || this.locked) return;
    this.history?.step();
    dissolveBundle(this.doc, bundle.block);
  }

  // «Вынуть из пучка»: the selected link is a line of its own; a bundle
  // left with one link is taken apart.
  takeOutOfBundle(): void {
    const bundle = this.linkBundle();
    if (!bundle || this.locked) return;
    this.history?.step();
    takeOutOfBundle(this.doc, this.selectedIds);
  }

  // «Вести по пучку»: the selected link along its bundle's shared route, or
  // on its own route while it stays in the bundle (bundle-doc.ts).
  setBundleFollow(follow: boolean): void {
    if (!this.linkBundle() || this.locked) return;
    this.history?.step();
    followBundle(this.doc, this.selectedIds, follow);
  }

  // «Выделить весь пучок» (the selected link's, the selected block's).
  selectBundle(): void {
    const bundle = this.bundleTarget();
    if (!bundle) return;
    this.selectedIds = [...bundle.members];
    this.render();
    this.emit();
  }

  // The trunk's grip, while a bundle is selected whole (or its trunk is
  // dragged): its spot on screen, over the first arm's fork.
  bundleGripAt(): Point | null {
    const block =
      this.interaction.kind === "bundle" ? this.interaction.block : this.wholeBundle()?.block;
    const bundle = block ? this.bundles.bundles.get(block) : undefined;
    if (
      !bundle ||
      this.locked ||
      this.tool !== "select" ||
      this.editingId ||
      this.diagramEditing ||
      this.agentLocked(bundle.block)
    ) {
      return null;
    }
    const point = worldToScreen(this.camera, bundle.handle);
    return { x: point.x, y: point.y - GRIP_RISE };
  }

  // The grip pressed: the trunk follows the pointer (on the grid) until it
  // goes up; one undo step.
  grabTrunk(event: PointerEvent): void {
    const bundle = this.wholeBundle();
    if (!bundle || !this.bundleGripAt() || this.interaction.kind !== "idle" || this.spaceDown) {
      return;
    }
    this.finishEditing();
    this.history?.step();
    this.interaction = {
      kind: "bundle",
      pointerId: event.pointerId,
      block: bundle.block,
      start: screenToWorld(this.camera, this.localPoint(event)),
      offset: bundle.settings.offset,
    };
    this.app.canvas.setPointerCapture(event.pointerId);
    this.render();
  }

  // Arrow keys on the grip: the trunk a grid step that way.
  nudgeTrunk(dx: number, dy: number): void {
    const bundle = this.wholeBundle();
    if (!bundle || this.locked) return;
    this.history?.step(`bundle-offset:${bundle.block}`);
    updateBundle(this.doc, bundle.block, {
      ...bundle.settings,
      offset: movedOffset(bundle.settings.offset, { x: dx * GRID, y: dy * GRID }),
    });
  }

  // A bus's shared part as a view draws it (its colour as worked out with
  // the routes; print colours on the canvas too).
  // Its runs fade under lines crossing over them (`gaps`: this.gaps, or the
  // picture's); its own words on its trunk, on a patch of `surface` (what
  // its first link's label would sit on), hidden while typed.
  private busDraw(
    bundle: Bundle | undefined,
    gaps: ReadonlyMap<string, readonly Gap[]>,
    surface: number,
  ): Pick<DrawOptions, "bundle" | "bundleLabel"> {
    if (!bundle) return {};
    const bus = bundle.bus;
    const line = bundleLabelLine(bundle, this.byId.get(bundle.members[0] ?? ""));
    return {
      ...(bus && {
        bundle: {
          trunks: bus.trunks,
          color: resolveColor(bus.color, false),
          width: bus.width,
          radius: bus.radius,
          gaps: bus.trunks.map((_, i) => gaps.get(trunkLineId(bundle.block, i))),
        },
      }),
      ...(line && {
        bundleLabel: { line, surface, hidden: this.editingBundle === bundle.block },
      }),
    };
  }

  // The surface a bundle's words sit on: what its first link's label would.
  private bundleSurface(bundle: Bundle | undefined, dark: boolean, page: number, hidden?: string) {
    const link = bundle && this.byId.get(bundle.members[0] ?? "");
    return link ? this.surfaceOf(link, dark, page, hidden, this.drawnFrame) : page;
  }

  // The tick from the grip down to the fork it moves.
  private renderBundleGrip(): void {
    const grip = this.bundleGripAt();
    if (!grip) return;
    this.overlay
      .moveTo(grip.x, grip.y + GRIP_RISE - 10)
      .lineTo(grip.x, grip.y + GRIP_RISE)
      .stroke({ width: 1, color: this.ring, alpha: 0.7 });
  }

  // A press on a bundle (a link, or its trunk where there is no node): the
  // first picks the whole bundle, a press on the bundle selected (or on the
  // bundle of the selected link) picks the link there (bundle.ts pickLink).
  private selectBundleAt(node: StyledNode | undefined, world: Point): boolean {
    const block =
      node?.type === "line"
        ? this.bundles.owners.get(node.id)
        : !node || node.type === "frame" || node.type === "container"
          ? bundleAt(this.bundles, world, BUNDLE_HIT / this.camera.zoom)
          : null;
    const bundle = block ? this.bundles.bundles.get(block) : undefined;
    if (!bundle) return false;
    if (this.wholeBundle() === bundle || this.linkBundle() === bundle) {
      const own = (id: string) => {
        const line = this.byId.get(id);
        return line?.type === "line" ? linePath(line) : [];
      };
      const picked = pickLink(this.bundles, bundle.block, world, own);
      this.selectedIds = picked ? [picked] : [];
    } else {
      this.selectedIds = [...bundle.members];
    }
    this.render();
    this.emit();
    return true;
  }

  // A line's end let go after a drag (see bundleDrag): over a bundle's trunk
  // (as the bundles were when it began) the line joins it — the end back
  // where it was when the line's other end is on the bundle's block, else
  // attached to the block —; otherwise the bundle it left is tidied.
  private dropLineEnd(world: Point): void {
    const drag = this.bundleDrag;
    this.bundleDrag = null;
    if (!drag?.moved) return;
    const trunk = bundleAt(drag.snapshot, world, BUNDLE_HIT / this.camera.zoom, true);
    const line = this.byId.get(drag.lineId);
    // (A bundle this drag left with one link still has its settings.)
    const bundle = trunk
      ? (this.bundles.bundles.get(trunk) ?? drag.snapshot.bundles.get(trunk))
      : undefined;
    this.doc.transact(() => {
      if (bundle && this.byId.has(bundle.block) && line?.type === "line") {
        const fixed = drag.handle === "start" ? line.endBinding : line.startBinding;
        const key = drag.handle === "start" ? "startBinding" : "endBinding";
        const original = drag.original;
        if (fixed?.nodeId === bundle.block) {
          updateNode(
            this.doc,
            line.id,
            drag.handle === "start"
              ? { x1: original.x1, y1: original.y1, startBinding: original.startBinding ?? null }
              : { x2: original.x2, y2: original.y2, endBinding: original.endBinding ?? null },
          );
        } else if (fixed && fixed.nodeId !== bundle.block) {
          updateNode(this.doc, line.id, { [key]: { nodeId: bundle.block, side: null } });
        }
        gatherBundle(this.doc, bundle.block, [line.id], bundle.settings);
      }
      if (drag.block && drag.block !== trunk) tidyBundles(this.doc, new Set([drag.block]));
    });
  }

  // --- data models (er-diagram.ts: the model and its edits) ---

  // What is picked in the data model being edited; the column renamed in
  // place (ErOverlay's fields); a table being dragged and where it would go
  // (drawn there, written once when it is let go).
  private selectedEr: ErPick | null = null;
  private erEdit: { table: string; column: string } | null = null;
  // «Связь колонок» armed from this column: the next column picked in
  // another table gets a foreign key to it (Esc or any other pick drops it).
  private erLink: { table: string; column: string } | null = null;
  private erDrag: {
    nodeId: string;
    table: string;
    placed: ReturnType<typeof placeErTable> | null;
  } | null = null;

  // The selected data model, when it can change.
  private erNode(): (StyledNode & ShapeNode) | null {
    const node = this.selectedNodes().find((n) => n.type === "datamodel");
    return node?.type === "datamodel" && !this.locked ? node : null;
  }

  // The data model being edited (its items picked and changed), when it can
  // change.
  private editedEr(): (StyledNode & ShapeNode) | null {
    const node = this.erNode();
    return node && node.id === this.diagramEditing ? node : null;
  }

  // A data model as drawn: where a table being dragged would put it.
  private erShown(node: StyledNode & ShapeNode): StyledNode & ShapeNode {
    const placed = this.erDrag?.nodeId === node.id ? this.erDrag.placed : null;
    return placed ? { ...node, ...placed } : node;
  }

  // Writes a data model with its box (er-diagram.ts `erWrite`: the content's
  // corner follows the tables — from `at`, where it was meant to be —, the
  // box round them and the room it was given) and grows its frame: one undo
  // step (`mergeKey` merges repeated changes of one thing; null: part of the
  // step already begun). `placed`: the model as `placeErTable` wrote it.
  private writeEr(
    node: StyledNode & ShapeNode,
    settings: ErSettings,
    mergeKey?: string | null,
    placed?: ErWritten,
  ): void {
    const written = placed ?? erWrite(settings, contentCorner(node), node.room ?? null);
    if (mergeKey !== null) this.history?.step(mergeKey);
    this.doc.transact(() => {
      updateNode(this.doc, node.id, written);
      this.growFrame({ ...node, x: written.x, y: written.y }, written);
    });
  }

  // A data model's box follows its layout and the room it was given
  // (another client's change, a model made elsewhere): written after this
  // render, never by a viewer.
  private fitEr(node: StyledNode & ShapeNode): void {
    this.fitBox(node, layoutEr(node.er ?? parseEr(null)));
  }

  // A diagram's box holds its content (`size`) and the room it was given
  // (diagram.ts `fitDiagram`): rewritten after this render when it does not
  // (the content grew or shrank: an edit here, another client's, the agent's),
  // its frame grown to keep it; never by a viewer.
  private fitBox(node: StyledNode & ShapeNode, size: { width: number; height: number }): void {
    if (this.locked) return;
    const box = fitDiagram(node, size);
    if (sameBox(node, box)) return;
    queueMicrotask(() => {
      if (this.locked || !this.nodes.some((other) => other.id === node.id)) return;
      this.doc.transact(() => {
        updateNode(this.doc, node.id, box);
        this.growFrame(node, box);
      });
    });
  }

  // The content's box of a diagram on the canvas (at its natural size).
  private diagramContent(node: StyledNode & ShapeNode): Box {
    const size =
      node.type === "sequence"
        ? this.seqLayout(node)
        : node.type === "mindmap"
          ? this.mindLayout(node)
          : layoutEr(node.er ?? parseEr(null));
    return { ...contentCorner(node), width: size.width, height: size.height };
  }

  // The DDL card's text read into the selected model (er-text.ts): written
  // when it reads and says something; its errors and what the limits left
  // out are told back.
  setErText(text: string): { errors: TextError[]; notice: string | null } {
    const node = this.erNode();
    if (!node) return { errors: [], notice: null };
    const before = node.er ?? parseEr(null);
    const parsed = parseErDdl(text, before);
    if (parsed.errors.length === 0 && parsed.settings !== before) {
      this.writeEr(node, parsed.settings, "er:text");
    }
    return { errors: parsed.errors, notice: parsed.notice };
  }

  // The card's caret on a table's, a column's or a relation's line: it is
  // picked (the model opened for it).
  selectErText(id: string | null): void {
    const node = this.erNode();
    if (!node) return;
    if (this.diagramEditing !== node.id) this.enterDiagram(node.id);
    const settings = node.er ?? parseEr(null);
    const relation = settings.relations.find((r) => r.id === id);
    const table = settings.tables.find(
      (t) => t.id === id || t.table.columns.some((c) => c.id === id),
    );
    this.selectedEr = relation
      ? { table: relation.from.table, column: relation.from.column ?? null, relation: relation.id }
      : table
        ? { table: table.id, column: table.id === id ? null : id }
        : null;
    this.render();
    this.emit();
  }

  // The selected model's notation, types shown, keys only.
  setEr(patch: Partial<Pick<ErSettings, "notation" | "showTypes" | "keysOnly">>): void {
    const node = this.erNode();
    if (!node) return;
    this.writeEr(node, { ...(node.er ?? parseEr(null)), ...patch }, `er:${Object.keys(patch)}`);
  }

  // Picks a table of the model being edited, or a column of it.
  pickEr(table: string, column: string | null = null): void {
    const node = this.editedEr();
    const found = node?.er?.tables.find((t) => t.id === table);
    if (!found) return;
    const pick = {
      table,
      column: found.table.columns.some((c) => c.id === column) ? column : null,
    };
    if (this.finishErLink(pick)) return;
    this.selectedEr = pick;
    if (this.erEdit && this.erEdit.column !== this.selectedEr.column) this.erEdit = null;
    this.render();
    this.emit();
  }

  // Picks a relation of the model being edited (null: none): it is drawn in
  // the ring's violet, the columns at its ends lit in both tables.
  pickErRelation(id: string | null): void {
    const node = this.editedEr();
    const relation = id ? node?.er?.relations.find((r) => r.id === id) : undefined;
    if (!node || (id && !relation)) return;
    this.selectedEr = relation
      ? { table: relation.from.table, column: relation.from.column ?? null, relation: relation.id }
      : this.selectedEr && { table: this.selectedEr.table, column: null };
    this.erEdit = null;
    this.render();
    this.emit();
  }

  // Renames the picked column in place (Enter, F2, a double-click): its name
  // and type in fields over its row (ErOverlay).
  editErColumn(table?: string, column?: string): void {
    const node = this.editedEr();
    const pick = table && column ? { table, column } : this.selectedEr;
    const found = node?.er?.tables.find((t) => t.id === pick?.table);
    if (!found || !pick?.column || !found.table.columns.some((c) => c.id === pick.column)) return;
    this.selectedEr = { table: found.id, column: pick.column };
    this.erEdit = { table: found.id, column: pick.column };
    this.render();
    this.emit();
  }

  // The fields over `column` are gone (written or dropped by ErOverlay);
  // another column's, opened meanwhile, stay.
  finishErEdit(column: string): void {
    if (this.erEdit?.column !== column) return;
    this.erEdit = null;
    this.emit();
  }

  // A table's name, schema, folding or how many of its columns show.
  setErTable(table: string, patch: ErTablePatch): void {
    const node = this.erNode();
    if (!node) return;
    this.writeEr(
      node,
      setErTable(node.er ?? parseEr(null), table, patch),
      `er-table:${table}:${Object.keys(patch).join(",")}`,
    );
  }

  // A column's name, type, primary key or foreign key.
  setErColumn(table: string, column: string, patch: ErColumnPatch): void {
    const node = this.erNode();
    if (!node) return;
    this.writeEr(
      node,
      setErColumn(node.er ?? parseEr(null), table, column, patch),
      `er-column:${column}:${Object.keys(patch).join(",")}`,
    );
  }

  // «Таблица» (T): a new table right of the others, picked and in view.
  addErTable(): void {
    const node = this.editedEr();
    const added = node && addErTable(node.er ?? parseEr(null));
    if (!node || !added) return;
    this.selectedEr = { table: added.table, column: null };
    this.erEdit = null;
    this.writeEr(node, added.settings);
    const updated = this.nodes.find((n) => n.id === node.id);
    if (updated && updated.type !== "line") this.revealDiagram(updated);
  }

  // «+ Колонка» (Enter on a picked table): a column at the end of `table`
  // (the picked one; nothing without), picked and renamed in place so the
  // words typed next are its name.
  addErColumn(table?: string): void {
    const node = this.editedEr();
    const target = table ?? this.selectedEr?.table;
    const added = node && target ? addErColumn(node.er ?? parseEr(null), target) : null;
    if (!node || !target || !added) return;
    this.selectedEr = { table: target, column: added.column };
    this.erEdit = { table: target, column: added.column };
    this.writeEr(node, added.settings);
  }

  removeErTable(table: string): void {
    const node = this.erNode();
    if (!node) return;
    this.selectedEr = null;
    this.erEdit = null;
    this.writeEr(node, removeErTable(node.er ?? parseEr(null), table));
  }

  removeErColumn(table: string, column: string): void {
    const node = this.erNode();
    if (!node) return;
    this.selectedEr = { table, column: null };
    this.erEdit = null;
    this.writeEr(node, removeErColumn(node.er ?? parseEr(null), table, column));
  }

  // A relation gone (with the foreign key it comes from).
  removeErRelation(id: string): void {
    const node = this.erNode();
    const settings = node?.er ?? parseEr(null);
    const relation = settings.relations.find((r) => r.id === id);
    if (!node || !relation) return;
    const { from, to } = relation;
    const column = settings.tables
      .find((t) => t.id === from.table)
      ?.table.columns.find((c) => c.id === from.column);
    const keyed = column?.fk?.table === to.table && column.fk.column === to.column;
    this.selectedEr = { table: from.table, column: null };
    this.writeEr(
      node,
      keyed && from.column
        ? setErColumn(settings, from.table, from.column, { fk: null })
        : { ...settings, relations: settings.relations.filter((r) => r.id !== id) },
    );
  }

  // A column one place up or down in its table (the panel's ↑↓).
  moveErColumn(table: string, column: string, by: -1 | 1): void {
    const node = this.erNode();
    if (!node) return;
    this.writeEr(node, moveErColumn(node.er ?? parseEr(null), table, column, by));
  }

  // A table's header pulled (ErOverlay): the table drawn with its top-left
  // corner at `world` (on the grid), the object's box following it; nothing
  // is written until it is let go (`dropErTable`).
  previewErTable(table: string, world: Point): void {
    const node = this.editedEr();
    if (!node) return;
    this.erDrag = {
      nodeId: node.id,
      table,
      placed: placeErTable(
        node.er ?? parseEr(null),
        contentCorner(node),
        node.room ?? null,
        table,
        world,
        this.grid,
      ),
    };
    this.render();
  }

  // The dragged table let go: the model written once where it was drawn,
  // one undo step.
  dropErTable(): void {
    const drag = this.erDrag;
    this.erDrag = null;
    const node = this.editedEr();
    if (drag?.placed && node?.id === drag.nodeId) {
      this.writeEr(node, drag.placed.er, undefined, drag.placed);
    } else {
      this.render();
    }
  }

  // The drag ended without a drop (cancelled, the model gone): as it was.
  cancelErTableDrag(): void {
    if (!this.erDrag) return;
    this.erDrag = null;
    this.render();
  }

  // «Разложить по связям».
  arrangeErTables(): void {
    const node = this.erNode();
    if (node) this.writeEr(node, arrangeEr(node.er ?? parseEr(null)));
  }

  // A column's dot dragged onto another table's column: a foreign key.
  connectEr(from: ErPick, to: ErPick): void {
    const node = this.editedEr();
    const next = node && connectEr(node.er ?? parseEr(null), from, to);
    if (!node || !next) return;
    this.selectedEr = { table: from.table, column: from.column };
    this.writeEr(node, next);
  }

  // The data model's «Заметка» on the toolbar: a note callout attached to
  // the model being edited (the mode is left for its words).
  addErNote(): void {
    const node = this.editedEr();
    if (node) this.addCallout(node.id);
  }

  // «Связь колонок» on the toolbar: armed from the picked column (the next
  // column picked in another table gets the foreign key), pressed again it
  // is dropped. Nothing without a picked column.
  linkErColumn(): void {
    const pick = this.selectedEr;
    if (this.erLink) this.erLink = null;
    else if (this.editedEr() && pick?.column && !pick.relation) {
      this.erLink = { table: pick.table, column: pick.column };
    }
    this.erEdit = null;
    this.render();
    this.emit();
  }

  // A pick while «Связь колонок» is armed: a column of another table gets
  // the link (er-diagram.ts `connectEr`, one undo step); any other pick
  // drops it and is taken as usual. True when linked.
  private finishErLink(pick: ErPick | null): boolean {
    const from = this.erLink;
    if (!from) return false;
    this.erLink = null;
    const node = this.editedEr();
    const next = node && pick && connectEr(node.er ?? parseEr(null), from, pick);
    if (!node || !next) return false;
    this.selectedEr = { table: from.table, column: from.column };
    this.erEdit = null;
    this.writeEr(node, next);
    return true;
  }

  // Where the edited model's tables are (ErOverlay places its fields by them
  // every frame): on screen, and their top-left corners in the world; the
  // scale from the model to the screen (the camera's zoom: models are never
  // scaled), the camera's zoom.
  erPlaces(): {
    zoom: number;
    camera: number;
    tables: ReadonlyMap<string, { screen: Box; world: Point }>;
  } | null {
    const edited = this.editedDiagram();
    if (edited?.type !== "datamodel") return null;
    const node = this.erShown(edited);
    const inset = diagramInset(node);
    const laid = layoutEr(node.er ?? parseEr(null), undefined, erDrawnColumn(this.selectedEr));
    const tables = new Map<string, { screen: Box; world: Point }>();
    for (const t of laid.tables) {
      const world = toWorldBox(inset, { ...t.box, x: node.x + t.box.x, y: node.y + t.box.y });
      tables.set(t.id, { screen: this.screenBox(world), world: { x: world.x, y: world.y } });
    }
    return { zoom: this.camera.zoom, camera: this.camera.zoom, tables };
  }

  // The pointer over the edited model's fields: the wheel and pinch zoom
  // and pan the canvas, a middle press or one with Space held pans it.
  wheel(event: WheelEvent): void {
    this.onWheel(event);
  }

  // Whether a press starts panning (middle button, Space held): ErOverlay
  // hands such a press to the canvas (`panFrom`).
  pansOn(event: PointerEvent): boolean {
    return event.button === 1 || this.spaceDown;
  }

  panFrom(event: PointerEvent): void {
    if (this.interaction.kind !== "idle") return;
    this.onPointerDown(event);
  }

  // --- mind maps ---

  private selectedMind: { nodeId: string; item: string } | null = null;
  private mindEditing: { nodeId: string; item: string; text: string } | null = null;

  private mindLinks(node: StyledNode): Record<string, string> {
    const links: Record<string, string> = {};
    if (node.type !== "mindmap") return links;
    const sheets = this.sheets();
    walk((node.mindmap ?? parseMindmap(null)).root, (item) => {
      const sheet = item.link && sheets.find((ref) => ref.frameId === item.link?.frame);
      if (sheet) links[item.id] = `Лист ${sheet.n}`;
    });
    return links;
  }

  private mindLayout(node: StyledNode & ShapeNode): MindmapLayout {
    return layoutMindmap(node.mindmap ?? parseMindmap(null), node);
  }

  private mindInfo(node: StyledNode & ShapeNode): Selection["mindmap"] {
    const settings = node.mindmap ?? parseMindmap(null);
    const id = this.selectedMind?.nodeId === node.id ? this.selectedMind.item : null;
    const found = id ? findNode(settings.root, id) : null;
    let parentLayout: MindLayout = settings.root.layout ?? "mindmap";
    if (found) {
      // The structure the node would inherit: its nearest ancestor's own.
      walk(settings.root, (item) => {
        if (item.layout && findNode(item, found.node.id) && item.id !== found.node.id) {
          parentLayout = item.layout;
        }
      });
    }
    const { text, lines } = toOutline(settings);
    return {
      settings,
      picked: found
        ? {
            node: found.node,
            depth: found.depth,
            parentLayout,
            color: mindColors(settings).get(found.node.id) ?? "grey",
          }
        : null,
      sheets: this.sheets().map((sheet) => ({ frameId: sheet.frameId, label: sheetLabel(sheet) })),
      text,
      lines: Object.fromEntries(lines),
    };
  }

  // A map's box follows its tree and the room it was given.
  private fitMindmap(node: StyledNode & ShapeNode): void {
    this.fitBox(node, this.mindLayout(node));
  }

  private writeMindmap(node: StyledNode & ShapeNode, root: MindNode, mergeKey?: string): void {
    const settings = parseMindmap({ ...node.mindmap, root });
    const box = fitDiagram(node, layoutMindmap(settings, node));
    this.history?.step(mergeKey);
    this.doc.transact(() => {
      updateNode(this.doc, node.id, { mindmap: settings, ...box });
      this.growFrame(node, box);
    });
  }

  setMindSettings(
    patch: Pick<Partial<MindmapSettings>, "colorByBranch" | "roundedBranches">,
  ): void {
    const node = this.ensureMindmap();
    if (!node) return;
    this.history?.step();
    const settings = parseMindmap({ ...(node.mindmap ?? parseMindmap(null)), ...patch });
    updateNode(this.doc, node.id, { mindmap: settings });
  }

  private pickedMind(): { node: StyledNode & ShapeNode; item: string } | null {
    const node = this.nodes.find((other) => other.id === this.selectedMind?.nodeId);
    if (node?.type !== "mindmap" || node.id !== this.diagramEditing || this.locked) return null;
    return { node, item: this.selectedMind?.item as string };
  }

  // The map the toolbar and the panel work on: the selected one.
  private ensureMindmap(): (StyledNode & ShapeNode) | null {
    if (this.locked) return null;
    const selected = this.selectedNodes().find((node) => node.type === "mindmap");
    return selected?.type === "mindmap" ? selected : null;
  }

  // Picks a node of a map (null: none), which is then being edited.
  private pickMind(nodeId: string, item: string | null): void {
    this.selectedIds = [nodeId];
    if (!this.locked) this.diagramEditing = nodeId;
    this.selectedMind = item ? { nodeId, item } : null;
    this.render();
    this.emit();
  }

  // The panel, the text or the outline picks a node of the map being edited
  // (null: none).
  selectMind(item: string | null): void {
    const node = this.editedDiagram();
    if (node?.type === "mindmap") this.pickMind(node.id, item);
  }

  // «Ветка» (in the panel's «Добавить»): a new branch from the centre, its
  // words typed straight away.
  addMindBranch(): void {
    const node = this.ensureMindmap();
    if (node) this.addMindUnder(node, (node.mindmap ?? parseMindmap(null)).root.id);
  }

  // «Узел» (in «Добавить»): a node at the end of the last branch (a branch
  // when there is none), its words typed straight away.
  addMindNode(): void {
    const node = this.ensureMindmap();
    if (!node) return;
    const root = (node.mindmap ?? parseMindmap(null)).root;
    this.addMindUnder(node, root.children.at(-1)?.id ?? root.id);
  }

  private addMindUnder(node: StyledNode & ShapeNode, parent: string): void {
    const root = (node.mindmap ?? parseMindmap(null)).root;
    const child: MindNode = { id: crypto.randomUUID(), text: "", children: [] };
    this.writeMindmap(node, addChild(root, parent, child));
    this.tool = "select";
    this.pickMind(node.id, child.id);
    this.startMindEdit(child.id);
  }

  // Tab: a child of the picked node (or of the centre), typed straight away.
  addMindChild(): void {
    const node = this.pickedMind()?.node ?? this.ensureMindmap();
    if (!node) return;
    const root = (node.mindmap ?? parseMindmap(null)).root;
    const parent = this.selectedMind?.nodeId === node.id ? this.selectedMind.item : root.id;
    const child: MindNode = { id: crypto.randomUUID(), text: "", children: [] };
    this.writeMindmap(node, addChild(root, parent, child));
    this.tool = "select";
    this.pickMind(node.id, child.id);
    this.startMindEdit(child.id);
  }

  // Enter: a sibling after the picked node, typed straight away.
  addMindSibling(): void {
    const picked = this.pickedMind();
    if (!picked) return;
    const root = (picked.node.mindmap ?? parseMindmap(null)).root;
    const sibling: MindNode = { id: crypto.randomUUID(), text: "", children: [] };
    this.writeMindmap(picked.node, addSibling(root, picked.item, sibling));
    this.pickMind(picked.node.id, sibling.id);
    this.startMindEdit(sibling.id);
  }

  removeMind(item?: string): void {
    const picked = this.pickedMind();
    if (!picked) return;
    const root = (picked.node.mindmap ?? parseMindmap(null)).root;
    const id = item ?? picked.item;
    if (id === root.id) return;
    const found = findNode(root, id);
    this.writeMindmap(picked.node, removeNode(root, id));
    this.pickMind(picked.node.id, found?.parent?.id ?? null);
  }

  moveMind(by: -1 | 1): void {
    const picked = this.pickedMind();
    if (!picked) return;
    const root = (picked.node.mindmap ?? parseMindmap(null)).root;
    this.writeMindmap(picked.node, moveNode(root, picked.item, by));
  }

  outdentMind(): void {
    const picked = this.pickedMind();
    if (!picked) return;
    const root = (picked.node.mindmap ?? parseMindmap(null)).root;
    this.writeMindmap(picked.node, outdent(root, picked.item));
  }

  // «Ветку → блоки на схеме» (mind-blocks.ts): the picked branch as blocks
  // and lines (in the default line style) on the map's frame right of (else
  // below) the map — the frame grows to hold them —; the map stays as it
  // is. The blocks are selected (the map's edit mode ends); one undo step.
  mindBranchToBlocks(): void {
    const picked = this.pickedMind();
    if (!picked || this.agentLocked(picked.node.id)) return;
    const made = branchToBlocks(picked.node.mindmap ?? parseMindmap(null), picked.item, {
      line: this.options.defaultStyle,
    });
    if (!made) return;
    const level = this.tree.parent.get(picked.node.id) ?? null;
    const found = level ? this.nodes.find((node) => node.id === level) : undefined;
    const frame = found?.type === "frame" ? found : null;
    const size = { width: made.width, height: made.height };
    const at = snapPoint(
      besideSpot(size, nodeBounds(picked.node), this.levelBoxes(level), frame && sheetArea(frame)),
    );
    const placed = offsetNodes(made.items, at.x, at.y);
    this.history?.step();
    this.doc.transact(() => {
      for (const { id, node } of placed) {
        addNode(this.doc, node.type !== "line" && frame ? { ...node, parent: frame.id } : node, id);
      }
      // Measured as one box from where they start (`growFrame` takes its
      // frame from `parent`).
      if (frame) this.growFrame({ ...frame, id: "", ...at, parent: frame.id }, size);
    });
    this.exitDiagram();
    this.context = [];
    this.selectedIds = [...made.blocks.values()];
    this.reveal(this.selectedIds);
    this.render();
    this.emit();
  }

  // A node's words, colour, structure, marks or folding changed.
  setMindNode(
    item: string,
    patch: {
      text?: string;
      color?: MindColor | null;
      layout?: MindLayout | null;
      progress?: number | null;
      priority?: 1 | 2 | 3 | null;
      done?: boolean;
      note?: string;
      link?: string | null;
      collapsed?: boolean;
    },
  ): void {
    const node = this.selectedNodes().find((candidate) => candidate.type === "mindmap");
    if (node?.type !== "mindmap" || this.locked) return;
    const root = (node.mindmap ?? parseMindmap(null)).root;
    const sheet = patch.link ? this.sheets().find((ref) => ref.frameId === patch.link) : null;
    const next = updateTree(root, item, (current) => {
      const changed: Record<string, unknown> = { ...current };
      const set = (key: string, value: unknown) => {
        if (value === null || value === false || value === "") delete changed[key];
        else if (value !== undefined) changed[key] = value;
      };
      set("text", patch.text?.replace(/\s*\n\s*/g, " "));
      if (patch.text !== undefined) changed.text = patch.text.replace(/\s*\n\s*/g, " ");
      set("color", patch.color);
      set("layout", patch.layout);
      set("progress", patch.progress);
      set("priority", patch.priority);
      set("done", patch.done === undefined ? undefined : patch.done || null);
      set("note", patch.note);
      set("collapsed", patch.collapsed === undefined ? undefined : patch.collapsed || null);
      if (patch.link === null) delete changed.link;
      else if (sheet) changed.link = { page: sheet.pageId, frame: sheet.frameId };
      return changed as unknown as MindNode;
    });
    this.writeMindmap(node, next, `mind:${item}:${Object.keys(patch).join(",")}`);
  }

  // «Структура» for the whole map, or for the picked branch (null: as its
  // parent).
  setMindLayout(layout: MindLayout | null): void {
    const node = this.ensureMindmap();
    if (!node) return;
    const root = (node.mindmap ?? parseMindmap(null)).root;
    const item = this.selectedMind?.nodeId === node.id ? this.selectedMind.item : root.id;
    this.selectedIds = [node.id];
    this.setMindNode(item, { layout: item === root.id ? (layout ?? "mindmap") : layout });
  }

  toggleMind(): void {
    const picked = this.pickedMind();
    if (!picked) return;
    const found = findNode((picked.node.mindmap ?? parseMindmap(null)).root, picked.item);
    if (!found || found.node.children.length === 0) return;
    this.setMindNode(picked.item, { collapsed: !found.node.collapsed });
  }

  // The outline beside the map changed: the map follows.
  setMindOutline(text: string): void {
    const node = this.selectedNodes().find((candidate) => candidate.type === "mindmap");
    if (node?.type !== "mindmap" || this.locked) return;
    const parsed = parseOutline(text, node.mindmap ?? parseMindmap(null));
    this.writeMindmap(node, parsed.settings.root, "mind:outline");
  }

  // Typing a node's words in place (the canvas shows an input over it).
  startMindEdit(item: string, initial?: string): void {
    const picked = this.pickedMind();
    if (!picked) return;
    const found = findNode((picked.node.mindmap ?? parseMindmap(null)).root, item);
    if (!found) return;
    this.mindEditing = { nodeId: picked.node.id, item, text: initial ?? found.node.text };
    this.render();
    this.emit();
  }

  // The words being typed (kept as they go, so leaving the node by a press
  // on the canvas, which comes before the field loses the focus, keeps them).
  typeMindEdit(text: string): void {
    if (this.mindEditing) this.mindEditing.text = text;
  }

  // The words typed: written (empty new nodes are dropped), and `then` runs:
  // Tab a child, Enter a sibling.
  finishMindEdit(text: string | null, then?: "child" | "sibling"): void {
    const editing = this.mindEditing;
    if (!editing) return;
    this.mindEditing = null;
    const node = this.nodes.find((other) => other.id === editing.nodeId);
    if (node?.type === "mindmap" && text !== null) {
      const root = (node.mindmap ?? parseMindmap(null)).root;
      const found = findNode(root, editing.item);
      if (found && !text.trim() && !found.node.text && found.parent) {
        this.writeMindmap(node, removeNode(root, editing.item), `mind:${editing.item}:text`);
        this.pickMind(node.id, found.parent.id);
      } else if (found && text !== found.node.text) {
        this.selectedIds = [node.id];
        this.setMindNode(editing.item, { text: text.trim() || found.node.text });
      }
    }
    if (then === "child") this.addMindChild();
    else if (then === "sibling") this.addMindSibling();
    else {
      this.render();
      this.emit();
    }
  }

  private mindEditState(): EditorState["mindEdit"] {
    const editing = this.mindEditing;
    if (!editing) return null;
    const node = this.nodes.find((other) => other.id === editing.nodeId);
    if (node?.type !== "mindmap") return null;
    const laid = this.mindLayout(node).nodes.find((n) => n.node.id === editing.item);
    if (!laid) return null;
    // Measured and placed as render-mindmap.ts draws the node's words.
    const font = MIND_TEXT[laid.level];
    const style = new TextStyle({
      fontFamily: FONT_STACKS.sans,
      fontSize: font.size,
      fontWeight: font.weight,
    });
    const words = CanvasTextMetrics.measureText(laid.node.text || " ", style);
    const marks = mindMarksWidth(laid, this.mindLinks(node));
    const place = mindTextPlace(laid, words.width, words.height, marks);
    // Laid out from the map's corner, shown where its content sits.
    const zoom = this.camera.zoom;
    const at = worldToScreen(
      this.camera,
      toWorld(diagramInset(node), { x: place.anchor, y: place.y }),
    );
    return {
      item: editing.item,
      text: editing.text,
      anchor: at.x,
      top: at.y + baselineShift(style, zoom, "input"),
      height: words.height * zoom,
      align: place.align,
      fontSize: font.size * zoom,
      fontWeight: font.weight,
      color: font.color,
      bare: laid.level === "pill",
    };
  }

  // The node of a map (being edited) a press at `world` reaches.
  private mindAt(world: Point, node: StyledNode & ShapeNode): string | null {
    if (node.type !== "mindmap" || this.agentLocked(node.id)) return null;
    return mindHit(this.mindLayout(node), this.diagramLocal(node, world));
  }

  // The «+» of the picked node of the map being edited a press at `world`
  // is on (mindmap.ts `mindPlusAt`).
  private mindPlusAt(world: Point, node: StyledNode & ShapeNode): MindPlus | null {
    const picked = this.pickedMind();
    if (picked?.node.id !== node.id || this.agentLocked(node.id)) return null;
    return mindPlusAt(this.mindLayout(node), picked.item, this.diagramLocal(node, world));
  }

  // Keys for the picked node: true when handled.
  private mindKey(event: KeyboardEvent): boolean {
    const picked = this.pickedMind();
    if (!picked || this.mindEditing) return false;
    const root = (picked.node.mindmap ?? parseMindmap(null)).root;
    const key = event.key;
    if (key === "Tab") {
      event.preventDefault();
      if (event.shiftKey) this.outdentMind();
      else this.addMindChild();
      return true;
    }
    if (key === "Enter") {
      event.preventDefault();
      if (picked.item === root.id) this.addMindChild();
      else this.addMindSibling();
      return true;
    }
    if (key === " ") {
      event.preventDefault();
      this.toggleMind();
      return true;
    }
    if (key === "F2") {
      event.preventDefault();
      this.startMindEdit(picked.item);
      return true;
    }
    if (key === "Delete" || key === "Backspace") {
      event.preventDefault();
      if (picked.item !== root.id) this.removeMind();
      return true;
    }
    if (key === "Escape") {
      this.pickMind(picked.node.id, null);
      return true;
    }
    if (key.startsWith("Arrow")) {
      event.preventDefault();
      if (event.altKey && (key === "ArrowUp" || key === "ArrowDown")) {
        this.moveMind(key === "ArrowUp" ? -1 : 1);
        return true;
      }
      const next = mindNeighbour(
        this.mindLayout(picked.node),
        root,
        picked.item,
        key as "ArrowLeft",
      );
      if (next) this.pickMind(picked.node.id, next);
      return true;
    }
    // Typing starts editing the words with that letter.
    if (key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      this.startMindEdit(picked.item, key);
      return true;
    }
    return false;
  }

  // --- sequence diagrams ---

  private selectedSeq: { nodeId: string; item?: string; participant?: string } | null = null;

  // The blocks of this page the participants of a diagram stand for (by
  // participant), found in one pass over the page. A participant whose block
  // is gone has none: it shows the name and icon it keeps, its link stays.
  private seqLinked(node: StyledNode): Map<string, StyledNode & ShapeNode> {
    const linked = new Map<string, StyledNode & ShapeNode>();
    if (node.type !== "sequence") return linked;
    const wanted = new Map<string, string[]>();
    for (const participant of node.sequence?.participants ?? []) {
      // Another page's block is the block index's (`namedSequence`).
      if (participant.ref && !crossPage(participant, this.here)) {
        wanted.set(participant.ref, [...(wanted.get(participant.ref) ?? []), participant.id]);
      }
    }
    if (wanted.size === 0) return linked;
    for (const other of this.nodes) {
      const block = wanted.has(other.id) ? this.asBlock(other) : null;
      for (const participant of block ? (wanted.get(other.id) ?? []) : []) {
        linked.set(participant, block as StyledNode & ShapeNode);
      }
    }
    return linked;
  }

  // Participants standing for blocks take the blocks' names (another page's
  // from the block index).
  private seqNames(node: StyledNode): Record<string, string> {
    const names: Record<string, string> = {};
    for (const [participant, block] of this.seqLinked(node)) {
      names[participant] = layerName(block);
    }
    for (const participant of node.type === "sequence" ? (node.sequence?.participants ?? []) : []) {
      const block = crossLink(participant, this.elsewhere, this.here)?.block;
      if (block) names[participant.id] = block.name;
    }
    return names;
  }

  // The diagram's scenario as shown: linked participants with their blocks'
  // names and icons (read live — another page's from the block index —,
  // never written back).
  private namedSequence(node: StyledNode & ShapeNode): SequenceSettings {
    const settings = node.sequence ?? parseSequence(null);
    const linked = this.seqLinked(node);
    return {
      ...settings,
      participants: settings.participants.map((p) => {
        const block = linked.get(p.id);
        return block
          ? { ...p, name: layerName(block), icons: block.icons ?? [] }
          : shownParticipant(p, crossLink(p, this.elsewhere, this.here));
      }),
    };
  }

  private seqLayout(node: StyledNode & ShapeNode): SequenceLayout {
    return layoutSequence(this.namedSequence(node), node);
  }

  // What the panel shows of a selected diagram: its scenario as shown, what
  // is picked, the page's blocks a participant may stand for and each
  // participant's block (one lookup per id).
  private sequenceInfo(node: StyledNode & ShapeNode): Selection["sequence"] {
    const settings = this.namedSequence(node);
    const picked = this.selectedSeq?.nodeId === node.id ? this.selectedSeq : null;
    const { text, lines } = toMermaid(settings);
    const byId = new Map(this.nodes.map((other) => [other.id, other]));
    const frameName = (id: string | undefined) =>
      id === undefined ? null : byId.get(id)?.text.trim().split("\n")[0] || "Фрейм";
    const sheetOf = (id: string) => ancestors(this.tree, id).at(-1);
    const sheet = sheetOf(node.id);
    const linked = this.seqLinked(node);
    return {
      settings,
      item: settings.items.find((item) => item.id === picked?.item) ?? null,
      participant: settings.participants.find((p) => p.id === picked?.participant) ?? null,
      blocks: this.nodes.flatMap((other) => {
        const block = this.asBlock(other);
        return block
          ? [
              {
                id: block.id,
                name: layerName(block),
                kind: participantKindOf(block),
                form: blockForm(block),
                frame: frameName(this.tree.parent.get(block.id)),
                ...(block.icons?.[0] && { icon: block.icons[0] }),
              },
            ]
          : [];
      }),
      elsewhere: this.elsewhere.pages,
      pageId: this.here,
      links: settings.participants.map((participant) => {
        const cross = crossLink(participant, this.elsewhere, this.here);
        if (cross) {
          const found = cross.block;
          return {
            participant: participant.id,
            name: participant.name,
            block: found && {
              id: found.id,
              name: found.name,
              form: found.form,
              sheet: found.frame,
              here: false,
              formatted: false,
              page: { id: found.page, name: found.pageName },
              ...(found.icons[0] && { icon: found.icons[0] }),
              sheets: 1,
            },
            lost: cross.lost,
          };
        }
        const block = linked.get(participant.id) ?? null;
        const referred = block?.ref ? byId.get(block.ref) : undefined;
        const source = (referred && this.asBlock(referred)) || block;
        const on = block ? sheetOf(block.id) : undefined;
        return {
          participant: participant.id,
          name: participant.name,
          block: block && {
            id: block.id,
            name: layerName(block),
            form: blockForm(block),
            sheet: frameName(on),
            here: on === sheet,
            formatted: Boolean(source?.rich),
            ...(source?.icons?.[0] && { icon: source.icons[0] }),
            sheets: blockSheets(block.id, this.nodes, sheetOf),
          },
          lost: participant.ref !== undefined && !byId.has(participant.ref),
        };
      }),
      text,
      lines: Object.fromEntries(lines),
    };
  }

  // A diagram's box follows its scenario and the room it was given.
  private fitSequence(node: StyledNode & ShapeNode): void {
    this.fitBox(node, this.seqLayout(node));
  }

  // A diagram's frame grows to keep it inside when the scenario grows (it
  // never shrinks by itself).
  private growFrame(node: StyledNode & ShapeNode, layout: { width: number; height: number }): void {
    const parent = this.tree.parent.get(node.id) ?? node.parent;
    const frame = this.nodes.find((other) => other.id === parent);
    if (frame?.type !== "frame") return;
    // A sheet of a format keeps its size (frames.ts `grownFrame`).
    const size = grownFrame(frame, { x: node.x, y: node.y, ...layout });
    if (size) updateNode(this.doc, frame.id, size);
  }

  // The sequence diagram the toolbar and the panel work on: the selected one.
  private ensureSequence(): (StyledNode & ShapeNode) | null {
    if (this.locked) return null;
    const selected = this.selectedNodes().find((node) => node.type === "sequence");
    return selected?.type === "sequence" ? selected : null;
  }

  private writeSequence(
    node: StyledNode & ShapeNode,
    settings: SequenceSettings,
    mergeKey?: string,
  ): void {
    const next = parseSequence(settings);
    const box = fitDiagram(node, layoutSequence(next, node));
    this.history?.step(mergeKey);
    this.doc.transact(() => {
      updateNode(this.doc, node.id, { sequence: next, ...box });
      this.growFrame(node, box);
    });
  }

  // Picks an item or a participant of a diagram (null: nothing), which is
  // then being edited.
  private pickSeq(nodeId: string, pick: { item?: string; participant?: string } | null): void {
    this.selectedIds = [nodeId];
    if (!this.locked) this.diagramEditing = nodeId;
    this.selectedSeq = pick ? { nodeId, ...pick } : null;
    this.render();
    this.emit();
  }

  // The panel, the text or the outline picks an item or a participant of the
  // diagram being edited (null: nothing).
  selectSeq(pick: { item?: string; participant?: string } | null): void {
    const node = this.editedDiagram();
    if (node?.type === "sequence") this.pickSeq(node.id, pick);
  }

  // Where new items go: after the picked one, else at the end.
  private seqInsertAt(settings: SequenceSettings, node: StyledNode): number {
    const picked = this.selectedSeq?.nodeId === node.id ? this.selectedSeq.item : undefined;
    const index = settings.items.findIndex((item) => item.id === picked);
    if (index === -1) return settings.items.length;
    return itemSpan(settings.items, index)[1] + 1;
  }

  addParticipant(): void {
    const node = this.ensureSequence();
    if (!node) return;
    const settings = node.sequence ?? parseSequence(null);
    if (settings.participants.length >= MAX_PARTICIPANTS) return;
    const id = crypto.randomUUID();
    this.writeSequence(node, {
      ...settings,
      participants: [
        ...settings.participants,
        {
          id,
          name: `Участник ${settings.participants.length + 1}`,
          kind: "service",
          tone: nextTone(settings.participants),
        },
      ],
    });
    this.tool = "select";
    this.pickSeq(node.id, { participant: id });
  }

  addSeqMessage(from?: string, to?: string, at?: number): void {
    const node = this.ensureSequence();
    if (!node) return;
    const settings = node.sequence ?? parseSequence(null);
    const people = settings.participants;
    if (people.length === 0) return;
    const picked = settings.items.find((item) => item.id === this.selectedSeq?.item);
    const sender = from ?? (picked?.type === "message" ? picked.to : (people[0] as Participant).id);
    const index = people.findIndex((p) => p.id === sender);
    const receiver = to ?? (people[index + 1] ?? people[index - 1] ?? people[0])?.id ?? sender;
    const id = crypto.randomUUID();
    const position = at ?? this.seqInsertAt(settings, node);
    const items = [...settings.items];
    items.splice(position, 0, {
      type: "message",
      id,
      from: sender,
      to: receiver,
      text: sender === receiver ? "шаг()" : "вызов()",
      kind: "sync",
    });
    this.writeSequence(node, { ...settings, items });
    this.tool = "select";
    this.pickSeq(node.id, { item: id });
  }

  addSeqNote(): void {
    const node = this.ensureSequence();
    if (!node) return;
    const settings = node.sequence ?? parseSequence(null);
    const picked = settings.items.find((item) => item.id === this.selectedSeq?.item);
    const over =
      this.selectedSeq?.participant ??
      (picked?.type === "message" ? picked.to : settings.participants[0]?.id);
    if (!over) return;
    const id = crypto.randomUUID();
    const items = [...settings.items];
    items.splice(this.seqInsertAt(settings, node), 0, { type: "note", id, over, text: "Заметка" });
    this.writeSequence(node, { ...settings, items });
    this.tool = "select";
    this.pickSeq(node.id, { item: id });
  }

  addSeqDivider(): void {
    const node = this.ensureSequence();
    if (!node) return;
    const settings = node.sequence ?? parseSequence(null);
    const id = crypto.randomUUID();
    const items = [...settings.items];
    items.splice(this.seqInsertAt(settings, node), 0, { type: "divider", id, text: "пауза" });
    this.writeSequence(node, { ...settings, items });
    this.pickSeq(node.id, { item: id });
  }

  // «Фрагмент»: the picked item (or the last message) wrapped in one.
  wrapSeq(op: FragmentOp): void {
    const node = this.ensureSequence();
    if (!node) return;
    const settings = node.sequence ?? parseSequence(null);
    const target =
      settings.items.find((item) => item.id === this.selectedSeq?.item) ??
      [...settings.items].reverse().find((item) => item.type === "message");
    if (!target || target.type === "else" || target.type === "end") return;
    const start = crypto.randomUUID();
    this.writeSequence(node, {
      ...settings,
      items: wrapItem(settings.items, target.id, op, { start, end: crypto.randomUUID() }),
    });
    this.tool = "select";
    this.pickSeq(node.id, { item: start });
  }

  // «Иначе» for the picked alt or par: a split before its end.
  addSeqElse(): void {
    const node = this.selectedNodes().find((candidate) => candidate.type === "sequence");
    if (node?.type !== "sequence" || this.locked) return;
    const settings = node.sequence ?? parseSequence(null);
    const index = settings.items.findIndex((item) => item.id === this.selectedSeq?.item);
    if (settings.items[index]?.type !== "start") return;
    const [, end] = itemSpan(settings.items, index);
    const items = [...settings.items];
    const id = crypto.randomUUID();
    items.splice(end, 0, { type: "else", id, text: "иначе" });
    this.writeSequence(node, { ...settings, items });
    this.pickSeq(node.id, { item: id });
  }

  setSeqItem(
    id: string,
    patch: {
      text?: string;
      kind?: MessageKind;
      from?: string;
      to?: string;
      op?: FragmentOp;
      over?: string;
      // A message's own step number on or off (sequence.ts `numbered`).
      numbered?: boolean;
    },
  ): void {
    const node = this.selectedNodes().find((candidate) => candidate.type === "sequence");
    if (node?.type !== "sequence" || this.locked) return;
    const settings = node.sequence ?? parseSequence(null);
    const items = settings.items.map((item) => {
      if (item.id !== id) return item;
      const { numbered, ...rest } = patch;
      const next = { ...item } as Record<string, unknown>;
      for (const [key, value] of Object.entries(rest)) {
        if (value !== undefined && key in next) next[key] = value;
      }
      if (item.type === "message" && numbered !== undefined) {
        if (numbered) delete next.numbered;
        else next.numbered = false;
      }
      return next as unknown as SeqItem;
    });
    this.writeSequence(node, { ...settings, items }, `seq:${id}:${Object.keys(patch).join(",")}`);
  }

  setParticipant(
    id: string,
    change: {
      name?: string;
      caption?: string;
      kind?: ParticipantKind;
      tone?: SeqTone;
      ref?: string | null;
      // With `ref`: the page of that block when it is another page's.
      refPage?: string;
    },
  ): void {
    const node = this.selectedNodes().find((candidate) => candidate.type === "sequence");
    if (node?.type !== "sequence" || this.locked) return;
    const settings = node.sequence ?? parseSequence(null);
    let patch = change;
    // A participant standing for a block takes its name from it: the block's
    // words change (their first line; formatted words stay as they are).
    const linked = settings.participants.find((p) => p.id === id)?.ref;
    const named = linked ? this.plusBlock(linked) : null;
    if (patch.name !== undefined && named) {
      const source = this.seqNameBlock(named);
      const name = patch.name.trim();
      if (source && name && name !== layerName(source)) {
        const lines = source.text.split("\n");
        lines[0] = name;
        this.history?.step(`rename:${source.id}`);
        updateNodeText(this.doc, source.id, lines.join("\n"));
      }
      const { name: _name, ...rest } = patch;
      if (Object.keys(rest).length === 0) return;
      patch = rest;
    }
    const participants = settings.participants.map((p) => {
      if (p.id !== id) return p;
      const next: Participant = { ...p };
      if (patch.name !== undefined) next.name = patch.name;
      if (patch.caption !== undefined) {
        if (patch.caption.trim()) next.caption = patch.caption;
        else delete next.caption;
      }
      if (patch.kind) next.kind = patch.kind;
      if (patch.tone) next.tone = patch.tone;
      const elsewhere = (page: string | undefined, ref: string | undefined) =>
        page && ref && page !== this.here ? this.elsewhere.get(page, ref) : null;
      if (patch.ref === null) {
        // Unlinked: the block's name and icon stay as its own (another
        // page's as the block index shows them).
        const block = p.ref && !crossPage(p, this.here) ? this.plusBlock(p.ref) : null;
        const other = elsewhere(p.refPage, p.ref);
        const shown = block
          ? { name: layerName(block), icons: block.icons ?? [] }
          : other && { name: other.name, icons: other.icons };
        if (shown) {
          next.name = shown.name;
          if (shown.icons.length) next.icons = [...shown.icons];
          else delete next.icons;
        }
        delete next.ref;
        delete next.refPage;
      } else if (patch.ref && patch.refPage && patch.refPage !== this.here) {
        // Another page's block: its name, kind and icon kept as its own.
        const other = elsewhere(patch.refPage, patch.ref);
        if (other) return linkElsewhere(next, other);
      } else if (patch.ref) {
        const block = this.plusBlock(patch.ref);
        next.ref = patch.ref;
        delete next.refPage;
        if (block) {
          next.name = layerName(block);
          next.kind = participantKindOf(block);
        }
      }
      return next;
    });
    this.writeSequence(
      node,
      { ...settings, participants },
      `participant:${id}:${Object.keys(patch).join(",")}`,
    );
  }

  moveSeq(id: string, by: -1 | 1): void {
    const node = this.selectedNodes().find((candidate) => candidate.type === "sequence");
    if (node?.type !== "sequence" || this.locked) return;
    const settings = node.sequence ?? parseSequence(null);
    const participant = settings.participants.findIndex((p) => p.id === id);
    if (participant !== -1) {
      const other = participant + by;
      if (other < 0 || other >= settings.participants.length) return;
      const participants = [...settings.participants];
      [participants[participant], participants[other]] = [
        participants[other] as Participant,
        participants[participant] as Participant,
      ];
      this.writeSequence(node, { ...settings, participants });
      return;
    }
    const items = moveItem(settings.items, id, by);
    if (items) this.writeSequence(node, { ...settings, items });
  }

  // «Порядок» on what is picked in the diagram being edited (the design's
  // 2.5–2.9): a sequence's row or participant, a map's node among its
  // siblings, a table's column (`arrangeSteps`); one undo step.
  arrangeDiagramPick(op: ArrangeOp): void {
    if (this.locked) return;
    const seq = this.selectedSeq;
    const node = this.selectedNodes().find((candidate) => candidate.type === "sequence");
    if (seq && node?.type === "sequence") {
      const settings = node.sequence ?? parseSequence(null);
      const participant = seq.participant;
      const next = participant
        ? arrangeSteps(settings.participants, op, (list, by) => {
            const index = list.findIndex((p) => p.id === participant);
            const other = index + by;
            if (index === -1 || other < 0 || other >= list.length) return null;
            const moved = [...list];
            [moved[index], moved[other]] = [
              moved[other] as Participant,
              moved[index] as Participant,
            ];
            return moved;
          })
        : null;
      if (next) this.writeSequence(node, { ...settings, participants: next });
      const item = seq.item;
      const items =
        item && arrangeSteps(settings.items, op, (list, by) => moveItem(list, item, by));
      if (items) this.writeSequence(node, { ...settings, items });
      return;
    }
    const mind = this.pickedMind();
    if (mind) {
      const root = (mind.node.mindmap ?? parseMindmap(null)).root;
      const next = arrangeSteps(root, op, (tree, by) => moveNode(tree, mind.item, by));
      if (next) this.writeMindmap(mind.node, next);
      return;
    }
    const er = this.erNode();
    const pick = this.selectedEr;
    if (er && pick?.column) {
      const { table, column } = pick;
      const next = arrangeSteps(er.er ?? parseEr(null), op, (settings, by) =>
        moveErColumn(settings, table, column, by),
      );
      if (next) this.writeEr(er, next);
    }
  }

  removeSeq(id: string): void {
    const node = this.selectedNodes().find((candidate) => candidate.type === "sequence");
    if (node?.type !== "sequence" || this.locked) return;
    const settings = node.sequence ?? parseSequence(null);
    const next = settings.participants.some((p) => p.id === id)
      ? removeParticipant(settings, id)
      : { ...settings, items: removeItem(settings.items, id) };
    this.writeSequence(node, next);
    this.pickSeq(node.id, null);
  }

  setSeqNumbered(numbered: boolean): void {
    const node = this.selectedNodes().find((candidate) => candidate.type === "sequence");
    if (node?.type !== "sequence" || this.locked) return;
    const { numbered: _numbered, ...settings } = node.sequence ?? parseSequence(null);
    this.writeSequence(node, numbered ? settings : { ...settings, numbered: false });
  }

  // The text beside the diagram changed: read back when it has no errors
  // (the errors are returned for the editor to mark).
  setSequenceText(text: string): TextError[] {
    const node = this.selectedNodes().find((candidate) => candidate.type === "sequence");
    if (node?.type !== "sequence" || this.locked) return [];
    const parsed = parseMermaidSequence(text, this.namedSequence(node));
    if (parsed.errors.length > 0) return parsed.errors;
    this.writeSequence(node, parsed.settings, "seq:text");
    return [];
  }

  // PlantUML pasted into the import: replaces the scenario.
  importPlantUml(text: string): TextError[] {
    const node = this.selectedNodes().find((candidate) => candidate.type === "sequence");
    if (node?.type !== "sequence" || this.locked) return [];
    const { text: mermaid, kinds } = plantUmlToMermaid(text);
    const parsed = parseMermaidSequence(mermaid, { participants: [], items: [] });
    if (parsed.errors.length > 0) return parsed.errors;
    const names = aliases(parsed.settings.participants);
    const participants = parsed.settings.participants.map((p) => ({
      ...p,
      kind: kinds.get((names.get(p.id) ?? "").toLowerCase()) ?? p.kind,
    }));
    this.writeSequence(node, { ...parsed.settings, participants });
    return [];
  }

  // What a press at `world` reaches in a diagram being edited: an item or a
  // head, or a lifeline (to pull a new message from).
  private seqAt(
    world: Point,
    node: StyledNode & ShapeNode,
  ): { pick: { item?: string; participant?: string } } | { lifeline: string } | null {
    if (node.type !== "sequence" || this.agentLocked(node.id)) return null;
    const layout = this.seqLayout(node);
    const local = this.diagramLocal(node, world);
    const hit = sequenceHit(layout, local);
    if (hit) return { pick: hit };
    const reach = 8 / this.camera.zoom;
    const lifeline = lifelineAt(layout, local, reach);
    return lifeline ? { lifeline } : null;
  }

  // --- editing a sequence on the canvas (sequence-edit.ts, the design's 2.1–2.5) ---

  // The gap between heads under the pointer: its «+» shows.
  private seqGap: { nodeId: string; index: number } | null = null;
  // The «+» popover: a new participant for the gap before `index`.
  private seqInsert: { nodeId: string; index: number } | null = null;
  // A pulled message waiting for its words and type: its arrow at `y` (the
  // diagram's own units) and the popover by it.
  private seqDraft: (MessageDraft & { nodeId: string; y: number }) | null = null;
  // Words typed in place: a message's, or a participant's name (`start`: as
  // they were).
  private seqLabel: {
    nodeId: string;
    kind: "message" | "participant";
    id: string;
    start: string;
    text: string;
  } | null = null;

  private editedSequence(): (StyledNode & ShapeNode) | null {
    const node = this.editedDiagram();
    return node?.type === "sequence" ? node : null;
  }

  // A point and a box of a diagram's own layout on screen.
  private seqScreen(node: StyledNode & ShapeNode, p: Point): Point {
    return worldToScreen(this.camera, toWorld(diagramInset(node), p));
  }

  private seqScreenBox(node: StyledNode & ShapeNode, box: Box): Box {
    return this.screenBox(toWorldBox(diagramInset(node), box));
  }

  // What a sequence being edited shows picked, and the head being dragged
  // (drawn as its dashed place); null: it is not being edited.
  private seqSelection(node: StyledNode): SequenceSelection | null {
    if (this.diagramEditing !== node.id) return null;
    const picked = this.selectedSeq?.nodeId === node.id ? this.selectedSeq : null;
    const drag = this.interaction;
    const moving =
      drag.kind === "seqHead" && drag.id === node.id && drag.moved ? drag.target : null;
    // Being edited: never null (an empty one's place is shown over it then).
    return {
      ...(picked?.item && { item: picked.item }),
      ...(picked?.participant && { participant: picked.participant }),
      ...(moving && { moving }),
    };
  }

  private seqEditState(): SeqEditState | null {
    const node = this.editedSequence();
    if (!node) return null;
    const mine = <T extends { nodeId: string }>(value: T | null) =>
      value?.nodeId === node.id ? value : null;
    const insert = mine(this.seqInsert);
    const draft = mine(this.seqDraft);
    const label = mine(this.seqLabel);
    const drag = this.interaction;
    const dragged =
      drag.kind === "seqHead" && drag.id === node.id && drag.moved
        ? this.namedSequence(node).participants.find((p) => p.id === drag.target)
        : undefined;
    return {
      empty: (node.sequence?.participants.length ?? 0) === 0,
      insert: insert && { index: insert.index },
      draft: draft && { kind: draft.kind, self: draft.from === draft.to },
      label: label && { kind: label.kind, id: label.id, text: label.start },
      drag: dragged ? { participant: dragged } : null,
    };
  }

  // Where the sequence's overlays go now (screen px); null: none is edited.
  seqPlaces(): SeqPlaces | null {
    const node = this.editedSequence();
    if (!node) return null;
    const layout = this.seqLayout(node);
    const size = { width: layout.width, height: layout.height };
    let empty: SeqPlaces["empty"] = null;
    if (layout.participants.length === 0) {
      const place = emptyPlace(node, size);
      const top = this.seqScreen(node, { x: place.lifeline.x, y: place.lifeline.top });
      empty = {
        head: this.seqScreenBox(node, place.head),
        lifeline: {
          x: top.x,
          top: top.y,
          bottom: this.seqScreen(node, { x: place.lifeline.x, y: place.lifeline.bottom }).y,
        },
        card: this.seqScreenBox(node, emptyCardArea(node, size)),
      };
    }
    const open = this.seqInsert?.nodeId === node.id ? this.seqInsert : null;
    const gap = open ? headGaps(layout).find((g) => g.index === open.index) : undefined;
    const draft = this.seqDraft?.nodeId === node.id ? this.seqDraft : null;
    const arrow = draft ? this.seqDraftArrow(layout, draft) : null;
    let label: SeqPlaces["label"] = null;
    const typing = this.seqLabel?.nodeId === node.id ? this.seqLabel : null;
    if (typing?.kind === "message") {
      const laid = layout.messages.find((message) => message.item.id === typing.id);
      if (laid) {
        const anchor = messageWordsAnchor(laid);
        const at = this.seqScreen(node, anchor);
        label = {
          x: at.x,
          y: at.y,
          align: anchor.align,
          zoom: this.camera.zoom,
        };
      }
    } else if (typing?.kind === "participant") {
      const head = layout.participants.find((laid) => laid.participant.id === typing.id);
      if (head) {
        // The name's middle (its top is HEAD_NAME.top below the head's).
        const at = this.seqScreen(node, {
          x: head.x,
          y: head.head.y + HEAD_NAME.top + HEAD_NAME.size * 0.65,
        });
        label = {
          x: at.x,
          y: at.y,
          align: "center",
          zoom: this.camera.zoom,
        };
      }
    }
    let drag: Box | null = null;
    const dragging = this.interaction;
    if (dragging.kind === "seqHead" && dragging.id === node.id && dragging.moved) {
      const head = layout.participants.find((laid) => laid.participant.id === dragging.target);
      if (head) {
        const from = this.diagramLocal(node, dragging.start);
        const to = this.diagramLocal(node, dragging.current);
        drag = this.seqScreenBox(node, {
          ...head.head,
          x: head.head.x + to.x - from.x,
          y: head.head.y + to.y - from.y,
        });
      }
    }
    return {
      box: this.screenBox(nodeBounds(node)),
      empty,
      // The popover hangs under the gap's line (the design's 2.2).
      insert: gap ? this.seqScreen(node, { x: gap.x, y: gap.bottom }) : null,
      // The draft's popover sits over its arrow's head (the design's 2.4).
      draft:
        arrow && draft
          ? this.seqScreen(node, { x: arrow.x1 === arrow.x2 ? arrow.middle : arrow.x2, y: draft.y })
          : null,
      label,
      drag,
    };
  }

  // A pulled message's arrow: from its sender's lifeline to its receiver's
  // (a loop on one), and its middle.
  private seqDraftArrow(
    layout: SequenceLayout,
    draft: MessageDraft,
  ): { x1: number; x2: number; middle: number } | null {
    const from = layout.participants.find((laid) => laid.participant.id === draft.from);
    const to = layout.participants.find((laid) => laid.participant.id === draft.to);
    if (!from || !to) return null;
    return {
      x1: from.x,
      x2: to.x,
      middle: from === to ? from.x + 18 : (from.x + to.x) / 2,
    };
  }

  // Where a pull from a lifeline ends: the lifeline near the pointer, else
  // the one it started on (a call to itself) once it moved; null: a click.
  private seqPullTarget(
    node: StyledNode & ShapeNode,
    layout: SequenceLayout,
    pull: { from: string; start: Point; current: Point },
  ): string | null {
    const moved = Math.hypot(pull.current.x - pull.start.x, pull.current.y - pull.start.y);
    return (
      lifelineAt(layout, this.diagramLocal(node, pull.current), 60) ??
      (moved < 8 ? null : pull.from)
    );
  }

  // A press in the sequence being edited, before what is under it is picked:
  // what waits — a pulled message (it keeps its words), the «+» popover — is
  // settled first and takes the press; then a gap's «+» opens its popover,
  // the picked item's grip and a head start a drag. True when taken.
  private seqPress(
    node: StyledNode & ShapeNode,
    world: Point,
    screen: Point,
    event: PointerEvent,
    hit: ReturnType<CanvasEditor["seqAt"]>,
  ): boolean {
    const { pointerId } = event;
    const release = () => {
      if (this.app.canvas.hasPointerCapture(pointerId)) {
        this.app.canvas.releasePointerCapture(pointerId);
      }
      this.render();
      this.emit();
    };
    if (this.seqDraft) {
      this.commitSeqDraft();
      release();
      return true;
    }
    if (this.seqInsert) {
      this.seqInsert = null;
      release();
      return true;
    }
    if (node.type !== "sequence" || this.agentLocked(node.id)) return false;
    const layout = this.seqLayout(node);
    const gap = gapAt(layout, this.diagramLocal(node, world));
    if (gap) {
      // The popover's search takes the focus: the press must not move it
      // (no mousedown follows).
      event.preventDefault();
      this.seqInsert = { nodeId: node.id, index: gap.index };
      this.selectedSeq = null;
      release();
      return true;
    }
    const picked = this.selectedSeq?.nodeId === node.id ? this.selectedSeq.item : undefined;
    const grip = picked ? gripPlace(layout, picked) : null;
    if (picked && grip) {
      const at = this.seqScreen(node, grip);
      if (Math.hypot(at.x - screen.x, at.y - screen.y) <= SEQ_GRIP_REACH) {
        this.interaction = {
          kind: "seqItem",
          pointerId,
          id: node.id,
          target: picked,
          start: world,
          current: world,
          moved: false,
        };
        this.render();
        this.emit();
        return true;
      }
    }
    if (hit && "pick" in hit && hit.pick.participant) {
      this.selectedSeq = { nodeId: node.id, participant: hit.pick.participant };
      this.interaction = {
        kind: "seqHead",
        pointerId,
        id: node.id,
        target: hit.pick.participant,
        start: world,
        current: world,
        moved: false,
      };
      this.render();
      this.emit();
      return true;
    }
    return false;
  }

  // A head or an item dropped where it was dragged: the participant moves
  // with its lifeline and messages (their order kept), the item (a fragment
  // whole) to the row there. One undo step.
  private dropSeq(drag: Extract<Interaction, { kind: "seqHead" | "seqItem" }>): void {
    const node = this.nodes.find((other) => other.id === drag.id);
    if (node?.type !== "sequence" || this.locked) return;
    const settings = node.sequence ?? parseSequence(null);
    const layout = this.seqLayout(node);
    const at = this.diagramLocal(node, drag.current);
    if (drag.kind === "seqHead") {
      const participants = moveParticipantTo(
        settings.participants,
        drag.target,
        headSlot(layout, at.x),
      );
      if (participants) this.writeSequence(node, { ...settings, participants });
    } else {
      const items = moveItemTo(settings.items, drag.target, insertIndex(layout, at.y));
      if (items) this.writeSequence(node, { ...settings, items });
    }
  }

  // The «+» of the gap under the pointer (hovered heads' gaps).
  private updateSeqGap(screen: Point): void {
    const node = this.editedSequence();
    let next: { nodeId: string; index: number } | null = null;
    if (node && !this.locked && this.tool === "select" && !this.agentLocked(node.id)) {
      const local = this.diagramLocal(node, screenToWorld(this.camera, screen));
      const gap = gapAt(this.seqLayout(node), local);
      if (gap) next = { nodeId: node.id, index: gap.index };
    }
    if (next?.nodeId !== this.seqGap?.nodeId || next?.index !== this.seqGap?.index) {
      this.seqGap = next;
      this.render();
    }
  }

  // The pointer over a sequence being edited: a gap's «+», a grip or a head
  // to drag, a lifeline to pull a message from.
  private seqCursor(screen: Point): string | null {
    const node = this.editedSequence();
    if (!node || this.agentLocked(node.id)) return null;
    const world = screenToWorld(this.camera, screen);
    const layout = this.seqLayout(node);
    if (gapAt(layout, this.diagramLocal(node, world))) return "pointer";
    const picked = this.selectedSeq?.nodeId === node.id ? this.selectedSeq.item : undefined;
    const grip = picked ? gripPlace(layout, picked) : null;
    if (grip) {
      const at = this.seqScreen(node, grip);
      if (Math.hypot(at.x - screen.x, at.y - screen.y) <= SEQ_GRIP_REACH) return "grab";
    }
    const hit = this.seqAt(world, node);
    if (hit && "lifeline" in hit) return "crosshair";
    if (hit && "pick" in hit && hit.pick.participant) return "grab";
    return null;
  }

  // The sequence's affordances over the canvas (screen px): the band of the
  // lifeline a pull would end on and the arrow to the pointer, a pulled
  // message waiting for its words, a gap's «+», the picked item's grip, and
  // while something is dragged the place it would go.
  // The frame a move would drop the selection into, shown while dragging:
  // null on the page, and when every moved block is already in it.
  private dropHighlight(): string | null {
    const moving = this.interaction;
    if (moving.kind !== "move" || !moving.target) return null;
    const target = moving.target;
    const moved = this.selectedIds.flatMap((id) => {
      const node = this.byId.get(id);
      return node && node.type !== "line" ? [node] : [];
    });
    return moved.length > 0 && moved.every((node) => node.parent === target) ? null : target;
  }

  private renderSeqEdit(): void {
    const node = this.editedSequence();
    if (!node || this.locked) return;
    const layout = this.seqLayout(node);
    const at = (p: Point) => this.seqScreen(node, p);
    const ring = this.ring;
    const interaction = this.interaction;
    const arrow = (a: Point, b: Point, dashed = false) => {
      if (dashed) {
        const length = Math.abs(b.x - a.x);
        const dir = Math.sign(b.x - a.x) || 1;
        for (let t = 0; t < length; t += 9) {
          this.overlay.moveTo(a.x + dir * t, a.y).lineTo(a.x + dir * Math.min(length, t + 5), a.y);
        }
        this.overlay.stroke({ width: 1.8, color: ring });
      } else {
        this.overlay.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 1.8, color: ring });
      }
      const dir = Math.sign(b.x - a.x) || 1;
      this.overlay.poly([b.x, b.y, b.x - 9 * dir, b.y - 4.5, b.x - 9 * dir, b.y + 4.5]).fill(ring);
    };
    const loop = (a: Point, dashed: boolean) => {
      const z = this.camera.zoom;
      const right = a.x + 36 * z;
      const bottom = a.y + 18 * z;
      this.overlay
        .moveTo(a.x, a.y)
        .lineTo(right, a.y)
        .lineTo(right, bottom)
        .lineTo(a.x + 2, bottom)
        .stroke({ width: 1.5, color: ring, alpha: dashed ? 0.6 : 1 });
      this.overlay
        .poly([a.x + 2, bottom, a.x + 11, bottom - 4.5, a.x + 11, bottom + 4.5])
        .fill(ring);
    };

    // The lifeline a message would end on: a 12 px band, rounded.
    const band = (x: number) => {
      const top = at({ x, y: layout.lifelineTop });
      const bottom = at({ x, y: layout.lifelineBottom });
      this.overlay
        .roundRect(top.x - SEQ_TARGET_BAND / 2, top.y, SEQ_TARGET_BAND, bottom.y - top.y, 6)
        .fill({ color: ring, alpha: 0.14 });
    };

    // Pulling a message: the lifeline it would end on, the arrow so far.
    if (interaction.kind === "seqMessage" && interaction.id === node.id) {
      const from = layout.participants.find((laid) => laid.participant.id === interaction.from);
      const target = this.seqPullTarget(node, layout, interaction);
      const to = layout.participants.find((laid) => laid.participant.id === target);
      if (to) band(to.x);
      if (from) {
        const y = this.diagramLocal(node, interaction.start).y;
        const a = at({ x: from.x, y });
        this.overlay.circle(a.x, a.y, 4.5).fill(ring);
        const b = worldToScreen(this.camera, interaction.current);
        arrow(a, { x: b.x, y: a.y });
      }
    }

    // A pulled message waiting for its words: its arrow, as it will be.
    const draft = this.seqDraft?.nodeId === node.id ? this.seqDraft : null;
    const drafted = draft ? this.seqDraftArrow(layout, draft) : null;
    if (draft && drafted) {
      const a = at({ x: drafted.x1, y: draft.y });
      const reply = draft.kind === "reply";
      // The receiver's lifeline stays banded and the sender's end dotted
      // while the words are typed (the design's 2.4).
      band(drafted.x2);
      this.overlay.circle(a.x, a.y, 4.5).fill(ring);
      if (drafted.x1 === drafted.x2) loop(a, reply);
      else arrow(a, at({ x: drafted.x2, y: draft.y }), reply);
    }

    // The «+» of a gap between heads (hovered, or its popover open).
    const gapIndex =
      (this.seqInsert?.nodeId === node.id ? this.seqInsert.index : null) ??
      (this.seqGap?.nodeId === node.id && interaction.kind === "idle" ? this.seqGap.index : null);
    const gap = gapIndex !== null ? headGaps(layout).find((g) => g.index === gapIndex) : undefined;
    if (gap) {
      const top = at({ x: gap.x, y: gap.top });
      const bottom = at({ x: gap.x, y: gap.bottom });
      this.overlay
        .moveTo(top.x, top.y)
        .lineTo(bottom.x, bottom.y)
        .stroke({ width: 2, color: ring, cap: "round" });
      // The «+» on top of the line (the design's 2.2).
      const middle = top;
      this.overlay.circle(middle.x, middle.y, 10).fill(ring);
      const arm = 4.5;
      this.overlay
        .moveTo(middle.x - arm, middle.y)
        .lineTo(middle.x + arm, middle.y)
        .moveTo(middle.x, middle.y - arm)
        .lineTo(middle.x, middle.y + arm)
        .stroke({ width: 1.6, color: 0xffffff, cap: "round" });
    }

    // The picked item's grip (2 × 3 dots); while it is dragged, the row it
    // would go to.
    const picked = this.selectedSeq?.nodeId === node.id ? this.selectedSeq.item : undefined;
    const grip = picked ? gripPlace(layout, picked) : null;
    const draggingItem = interaction.kind === "seqItem" && interaction.id === node.id;
    if (grip && (interaction.kind === "idle" || draggingItem)) {
      const g = at(grip);
      this.overlay.roundRect(g.x - 5, g.y - 8, 10, 16, 3).fill({ color: 0xffffff, alpha: 0.9 });
      for (const dx of [-2, 2]) {
        for (const dy of [-4.5, 0, 4.5]) this.overlay.circle(g.x + dx, g.y + dy, 1.3);
      }
      this.overlay.fill(ring);
    }
    const first = layout.participants[0];
    const last = layout.participants.at(-1);
    if (draggingItem && interaction.moved && first && last) {
      const settings = node.sequence ?? parseSequence(null);
      const index = insertIndex(layout, this.diagramLocal(node, interaction.current).y);
      if (moveItemTo(settings.items, interaction.target, index)) {
        const y = boundaryY(layout, index);
        const a = at({ x: first.head.x, y });
        const b = at({ x: last.head.x + last.head.width, y });
        this.overlay
          .moveTo(a.x, a.y)
          .lineTo(b.x, b.y)
          .stroke({ width: 2, color: ring, cap: "round" });
      }
    }
    // A head being dragged: the place it would go.
    if (interaction.kind === "seqHead" && interaction.id === node.id && interaction.moved) {
      const settings = node.sequence ?? parseSequence(null);
      const slot = headSlot(layout, this.diagramLocal(node, interaction.current).x);
      if (moveParticipantTo(settings.participants, interaction.target, slot) && first) {
        // Across the heads only (the design's 2.3), not down the lifelines.
        const x = slotX(layout, slot);
        const a = at({ x, y: first.head.y });
        const b = at({ x, y: first.head.y + first.head.height });
        this.overlay
          .moveTo(a.x, a.y)
          .lineTo(b.x, b.y)
          .stroke({ width: 2, color: ring, cap: "round" });
      }
    }
  }

  // Enter in the popover by a pulled message: it is written with its words
  // and type (one undo step) and picked. Without arguments: as typed so far.
  commitSeqDraft(text?: string, kind?: MessageKind): void {
    const draft = this.seqDraft;
    if (!draft) return;
    this.seqDraft = null;
    const node = this.nodes.find((other) => other.id === draft.nodeId);
    if (node?.type === "sequence" && !this.locked) {
      const settings = node.sequence ?? parseSequence(null);
      const id = crypto.randomUUID();
      const next = settleDraft(
        settings,
        { ...draft, text: text ?? draft.text, kind: kind ?? draft.kind },
        "commit",
        id,
      );
      if (next !== settings) {
        this.writeSequence(node, next);
        if (this.diagramEditing === node.id) this.selectedSeq = { nodeId: node.id, item: id };
      }
    }
    this.render();
    this.emit();
  }

  // Esc there: nothing is written.
  cancelSeqDraft(): void {
    if (!this.seqDraft) return;
    this.seqDraft = null;
    this.render();
    this.emit();
  }

  // What is typed and picked there (kept should the press go elsewhere).
  typeSeqDraft(text: string, kind: MessageKind): void {
    if (!this.seqDraft) return;
    const redraw = kind !== this.seqDraft.kind;
    this.seqDraft.text = text;
    this.seqDraft.kind = kind;
    if (redraw) this.render();
  }

  // The «+» popover's choice: a participant standing for a block, or a new
  // one of a kind, put in its gap (those right of it shift) and picked.
  // `page`: the block is another page's (from the block index).
  insertSeqParticipant(
    choice: { block: string; page?: string } | { name: string; kind: ParticipantKind },
  ): void {
    const open = this.seqInsert;
    this.seqInsert = null;
    const node = open ? this.nodes.find((other) => other.id === open.nodeId) : undefined;
    if (!open || node?.type !== "sequence" || this.locked) {
      this.render();
      this.emit();
      return;
    }
    const settings = node.sequence ?? parseSequence(null);
    let participant: Participant | undefined;
    if (settings.participants.length >= MAX_PARTICIPANTS) {
      participant = undefined;
    } else if ("block" in choice && choice.page) {
      const other = this.elsewhere.get(choice.page, choice.block);
      participant = other
        ? participantsFor([other], settings.participants, this.here)[0]
        : undefined;
    } else if ("block" in choice) {
      const block = this.plusBlock(choice.block);
      participant = block
        ? participantsFromBlocks([this.seqBlock(block)], settings.participants)[0]
        : undefined;
    } else {
      participant = {
        id: crypto.randomUUID(),
        name: choice.name.trim() || `Участник ${settings.participants.length + 1}`,
        kind: choice.kind,
        tone: nextTone(settings.participants),
      };
    }
    if (!participant) {
      this.render();
      this.emit();
      return;
    }
    this.writeSequence(node, {
      ...settings,
      participants: insertParticipant(settings.participants, open.index, participant),
    });
    this.pickSeq(node.id, { participant: participant.id });
  }

  // The popover closed without a choice.
  closeSeqInsert(): void {
    if (!this.seqInsert) return;
    this.seqInsert = null;
    this.render();
    this.emit();
  }

  // A block as a participant may take it.
  private seqBlock(block: StyledNode & ShapeNode) {
    return {
      id: block.id,
      name: layerName(block),
      kind: block.type === "shape" ? block.kind : undefined,
      ...nodeBounds(block),
    };
  }

  // «Взять блоки со схемы»: participants standing for these blocks, left to
  // right, after the others.
  // `elsewhere`: blocks of other pages (from the block index), after this
  // page's, in the order picked.
  addSeqBlocks(
    ids: readonly string[],
    elsewhere: readonly { page: string; id: string }[] = [],
  ): void {
    const node = this.ensureSequence();
    if (!node) return;
    const settings = node.sequence ?? parseSequence(null);
    const blocks = ids.flatMap((id) => {
      const block = this.plusBlock(id);
      return block ? [this.seqBlock(block)] : [];
    });
    const local = participantsFromBlocks(blocks, settings.participants);
    const others = elsewhere.flatMap(({ page, id }) => this.elsewhere.get(page, id) ?? []);
    const made = [
      ...local,
      ...participantsFor(others, [...settings.participants, ...local], this.here),
    ];
    if (made.length === 0) return;
    this.writeSequence(node, { ...settings, participants: [...settings.participants, ...made] });
    this.tool = "select";
    this.pickSeq(node.id, null);
  }

  // Make a local participant of a sequence a real block beside the diagram,
  // linked to it, as one undo step (the participant panel's button, and the
  // agent's «Добавить на схему» — the participant need not be picked).
  makeParticipantBlock(sequenceId: string, participantId: string): void {
    const node = this.byId.get(sequenceId);
    if (this.locked || node?.type !== "sequence" || this.agentLocked(node.id)) return;
    // As stored (it stands for no block here, so it shows its own name).
    const settings = node.sequence ?? parseSequence(null);
    const participant = settings.participants.find((item) => item.id === participantId);
    // Not one standing for a block here or on another page (a lost link may
    // get a block of its own).
    const elsewhere = participant && crossLink(participant, this.elsewhere, this.here);
    if (!participant || (participant.ref && this.plusBlock(participant.ref)) || elsewhere?.block) {
      return;
    }
    // Its block is this page's now.
    const { refPage: _page, ...localPart } = participant;
    const kind = PARTICIPANT_INFO[participant.kind].shape;
    const [width, height] = shapeInfo(kind).size;
    const parent =
      ancestors(this.tree, node.id).find(
        (id) => this.nodes.find((item) => item.id === id)?.type === "frame",
      ) ?? null;
    const frame = this.nodes.find((item) => item.id === parent);
    const at = besideSpot(
      { width, height },
      nodeBounds(node),
      this.levelBoxes(parent),
      frame?.type === "frame" ? sheetArea(frame) : null,
    );
    const id = crypto.randomUUID();
    this.history?.step();
    this.doc.transact(() => {
      addNode(
        this.doc,
        {
          type: "shape",
          kind,
          ...at,
          width,
          height,
          parent,
          text: participant.name,
          icons: participant.icons,
          style: this.options.defaultStyle,
        },
        id,
      );
      updateNode(this.doc, node.id, {
        sequence: {
          ...settings,
          participants: settings.participants.map((item) =>
            item.id === participantId ? { ...localPart, ref: id } : item,
          ),
        },
      });
      if (frame?.type === "frame")
        this.growFrame({ ...frame, id, x: at.x, y: at.y, parent: frame.id }, { width, height });
    });
    this.reveal([id]);
    this.render();
    this.emit();
  }

  // Display settings of the selected sequence (the panel, in and out of its
  // edit mode): activation bars, how replies are drawn, the spacing.
  setSeqDisplay(patch: {
    activations?: boolean;
    replies?: "dashed" | "solid";
    density?: SeqDensity;
  }): void {
    const node = this.selectedNodes().find((candidate) => candidate.type === "sequence");
    if (node?.type !== "sequence" || this.locked) return;
    const settings: SequenceSettings = { ...(node.sequence ?? parseSequence(null)) };
    if (patch.activations === true) delete settings.activations;
    if (patch.activations === false) settings.activations = false;
    if (patch.replies === "dashed") delete settings.replies;
    if (patch.replies === "solid") settings.replies = "solid";
    if (patch.density === "normal") delete settings.density;
    else if (patch.density) settings.density = patch.density;
    this.writeSequence(node, settings);
  }

  // A double-click (or Enter, F2) on a message or a head of the sequence
  // being edited: its words typed in place. A participant standing for a
  // block takes its name from the block: the block's words change, unless
  // they are formatted (then it says so and nothing opens).
  startSeqLabel(kind: "message" | "participant", id: string): void {
    const node = this.editedSequence();
    if (!node || this.locked || this.agentLocked(node.id)) return;
    const named = this.namedSequence(node);
    let text: string;
    if (kind === "message") {
      const item = named.items.find((candidate) => candidate.id === id);
      if (item?.type !== "message") return;
      text = item.text;
    } else {
      const participant = named.participants.find((p) => p.id === id);
      if (!participant) return;
      // Another page's block is renamed there (its document is not open).
      const other = crossLink(participant, this.elsewhere, this.here)?.block;
      if (other) {
        this.options.onNotice?.(
          `Имя «${participant.name}» берётся из блока на странице «${other.pageName}» — измените его там`,
        );
        return;
      }
      const block = participant.ref ? this.plusBlock(participant.ref) : null;
      if (block && !this.seqNameBlock(block)) {
        this.options.onNotice?.(
          `Имя «${participant.name}» берётся из блока с форматированным текстом — измените его подпись на схеме`,
        );
        return;
      }
      text = participant.name;
    }
    this.selectedSeq = {
      nodeId: node.id,
      ...(kind === "message" ? { item: id } : { participant: id }),
    };
    this.seqLabel = { nodeId: node.id, kind, id, start: text, text };
    this.render();
    this.emit();
  }

  typeSeqLabel(text: string): void {
    if (this.seqLabel) this.seqLabel.text = text;
  }

  // Enter or a click elsewhere keeps the words (an empty name is not
  // taken), Esc (null) drops the change.
  finishSeqLabel(text: string | null): void {
    const label = this.seqLabel;
    if (!label) return;
    this.seqLabel = null;
    const value = text?.replace(/\s*\n\s*/g, " ").trim();
    if (value !== undefined && value !== label.start && !this.locked) {
      if (label.kind === "message") this.setSeqItem(label.id, { text: value });
      else if (value) this.setParticipant(label.id, { name: value });
    }
    this.render();
    this.emit();
  }

  // The block whose words a linked participant's name may be changed in:
  // the block itself, or the one it refers to; null when its words are
  // formatted.
  private seqNameBlock(block: StyledNode & ShapeNode): (StyledNode & ShapeNode) | null {
    const source = (block.ref && this.plusBlock(block.ref)) || block;
    return source.rich ? null : source;
  }

  // Leaving the mode: a pulled message keeps what was typed, words typed in
  // place are kept, the popover closes.
  private settleSeqEdit(): void {
    if (this.seqDraft) this.commitSeqDraft();
    if (this.seqLabel) this.finishSeqLabel(this.seqLabel.text);
    this.seqInsert = null;
    this.seqGap = null;
  }

  // Ctrl V of Mermaid's sequenceDiagram while a sequence is edited: it
  // replaces the scenario (what matches keeps its ids and blocks); text that
  // does not read says where. True when taken.
  private pasteIntoSequence(event: ClipboardEvent): boolean {
    const node = this.editedSequence();
    if (!node || this.locked || !this.ownsClipboard()) return false;
    if (event.clipboardData?.getData(CLIPBOARD_TYPE)) return false;
    const text = event.clipboardData?.getData("text/plain") ?? "";
    if (!isMermaidSequence(text)) return false;
    event.preventDefault();
    const parsed = parseMermaidSequence(text, this.namedSequence(node));
    const error = parsed.errors[0];
    if (error) {
      this.options.onNotice?.(`Не удалось разобрать, строка ${error.line}`);
      return true;
    }
    this.seqDraft = null;
    this.seqInsert = null;
    this.writeSequence(node, parsed.settings);
    this.selectedSeq = null;
    this.render();
    this.emit();
    return true;
  }

  // The whole diagram in view on entering it, clear of the breadcrumbs and
  // the toolbar (with its dashed frame and tag).
  private revealDiagram(node: StyledNode & ShapeNode): void {
    this.revealBox(editRevealBox(nodeBounds(node), this.camera.zoom), EDIT_REVEAL_COVER);
  }

  // --- diagrams as objects, edited in their own mode ---

  // The diagram being edited (its items are picked and changed only then);
  // null: the canvas.
  private diagramEditing: string | null = null;

  private editedDiagram(): (StyledNode & ShapeNode) | null {
    const node = this.diagramEditing
      ? this.nodes.find((candidate) => candidate.id === this.diagramEditing)
      : undefined;
    return node &&
      (node.type === "sequence" || node.type === "mindmap" || node.type === "datamodel")
      ? node
      : null;
  }

  // A canvas point in a diagram's own layout, laid out from its corner
  // (diagram.ts).
  private diagramLocal(node: StyledNode & ShapeNode, world: Point): Point {
    return toLocal(diagramInset(node), world);
  }

  // A frame's name (its first line).
  private frameName(id: string): string {
    const frame = this.nodes.find((node) => node.id === id);
    return frame?.text.trim().split("\n")[0] || "Фрейм";
  }

  // The name of the frame holding a node (null: on the page).
  private holderName(id: string): string | null {
    const frame = this.tree.parent.get(id);
    return frame ? this.frameName(frame) : null;
  }

  // Edits a diagram in its own mode («Редактировать», Enter, a double-click):
  // `id` (the selected diagram by default); `at` (world) picks what is under
  // it there. Not for viewers.
  enterDiagram(id?: string, at?: Point): void {
    const target = id ?? (this.selectedIds.length === 1 ? this.selectedIds[0] : undefined);
    const node = target ? this.nodes.find((candidate) => candidate.id === target) : undefined;
    if (
      !node ||
      (node.type !== "sequence" && node.type !== "mindmap" && node.type !== "datamodel") ||
      this.locked ||
      this.agentLocked(node.id)
    ) {
      return;
    }
    this.finishEditing();
    this.cancelInteraction();
    this.tool = "select";
    // Inside the groups it is in: the diagram itself is what is selected.
    this.context = chainOf(node).map((ref) => ref.id);
    this.selectedIds = [node.id];
    this.diagramEditing = node.id;
    this.selectedEr =
      at && node.type === "datamodel"
        ? erHit(node.er ?? parseEr(null), node, this.diagramLocal(node, at))
        : null;
    this.erEdit = null;
    this.erLink = null;
    this.erDrag = null;
    this.selectedSeq = null;
    this.selectedMind = null;
    this.seqGap = null;
    this.seqInsert = null;
    this.seqDraft = null;
    this.seqLabel = null;
    this.revealDiagram(node);
    if (at && node.type === "sequence") {
      const hit = this.seqAt(at, node);
      if (hit && "pick" in hit) this.selectedSeq = { nodeId: node.id, ...hit.pick };
    }
    if (at && node.type === "mindmap") {
      const item = this.mindAt(at, node);
      if (item) this.selectedMind = { nodeId: node.id, item };
    }
    this.updateCursor();
    this.render();
    this.emit();
  }

  // Leaves the diagram being edited (Esc, the breadcrumbs, a press outside
  // it); it stays selected as an object. Words being typed in a map's node
  // are kept.
  exitDiagram(): void {
    const id = this.diagramEditing;
    if (!id) return;
    if (this.mindEditing) this.finishMindEdit(this.mindEditing.text);
    this.settleSeqEdit();
    this.cancelInteraction();
    this.diagramEditing = null;
    this.selectedEr = null;
    this.erEdit = null;
    this.erLink = null;
    this.erDrag = null;
    this.selectedSeq = null;
    this.selectedMind = null;
    this.tool = "select";
    this.selectedIds = this.nodes.some((node) => node.id === id) ? [id] : [];
    this.updateCursor();
    this.render();
    this.emit();
  }

  // The mode holds while its diagram is there, the only thing selected and
  // free to change (anything selecting something else, a delete, the page
  // turning read-only or another's agent taking it ends it).
  private keepDiagramEdit(): void {
    const id = this.diagramEditing;
    if (!id) return;
    const node = this.editedDiagram();
    const holds =
      node !== null &&
      !this.locked &&
      !this.agentLocked(id) &&
      this.selectedIds.length === 1 &&
      this.selectedIds[0] === id;
    if (holds) {
      // What was picked may be gone (changed by someone else, the agent).
      const seq = this.selectedSeq;
      if (seq && node.type === "sequence") {
        const settings = node.sequence ?? parseSequence(null);
        const there = seq.item
          ? settings.items.some((item) => item.id === seq.item)
          : settings.participants.some((p) => p.id === seq.participant);
        if (!there) this.selectedSeq = null;
      }
      if (node.type === "datamodel") {
        const settings = node.er ?? parseEr(null);
        this.selectedEr = erKeepPick(settings, this.selectedEr);
        const edit = this.erEdit;
        const there = settings.tables
          .find((t) => t.id === edit?.table)
          ?.table.columns.some((c) => c.id === edit?.column);
        if (edit && !there) this.erEdit = null;
        const link = this.erLink;
        const linked = settings.tables
          .find((t) => t.id === link?.table)
          ?.table.columns.some((c) => c.id === link?.column);
        if (link && !linked) this.erLink = null;
      }
      const mind = this.selectedMind;
      if (mind && !findNode((node.mindmap ?? parseMindmap(null)).root, mind.item)) {
        this.selectedMind = null;
      }
      return;
    }
    this.diagramEditing = null;
    this.selectedEr = null;
    this.erEdit = null;
    this.erLink = null;
    this.erDrag = null;
    this.selectedSeq = null;
    this.selectedMind = null;
    if (this.mindEditing?.nodeId === id) this.mindEditing = null;
    this.seqGap = null;
    this.seqInsert = null;
    this.seqDraft = null;
    this.seqLabel = null;
  }

  private diagramState(): EditorState["diagram"] {
    const node = this.editedDiagram();
    return node
      ? {
          id: node.id,
          kind: node.type as DiagramKind,
          frame: this.holderName(node.id),
          peers: diagramPeers(
            this.awareness?.getStates() ?? new Map(),
            node.id,
            this.me?.id ?? null,
          ),
        }
      : null;
  }

  // Keys of the diagram being edited: true when handled. Its own keys (a
  // sequence's P M G N, a map's Tab Enter Space…) work only here; tools other
  // than the sticker do not.
  private diagramKey(event: KeyboardEvent, letter: string | null): boolean {
    const node = this.editedDiagram();
    if (!node) return false;
    if (event.key === "Tab" && node.type === "datamodel") {
      // Through its tables and the columns each draws.
      event.preventDefault();
      const next = erTabPick(node.er ?? parseEr(null), this.selectedEr, event.shiftKey);
      if (next) this.pickEr(next.table, next.column);
      return true;
    }
    if (event.key === "Tab" && node.type === "sequence") {
      event.preventDefault();
      const rows = diagramRows(node, this.nodes).filter((row) => row.pick !== null);
      if (rows.length) {
        const key = this.selectedSeq?.item ?? this.selectedSeq?.participant;
        const index = rows.findIndex((row) => row.key === key);
        const next =
          rows[
            index < 0
              ? event.shiftKey
                ? rows.length - 1
                : 0
              : (index + (event.shiftKey ? -1 : 1) + rows.length) % rows.length
          ]?.pick;
        if (next && ("item" in next || "participant" in next)) this.selectSeq(next);
      }
      return true;
    }
    if (event.key === "Escape" && this.erLink) {
      // «Связь колонок» dropped; the column stays picked.
      this.erLink = null;
      this.render();
      this.emit();
      return true;
    }
    if (event.key === "Escape" && (this.seqDraft || this.seqInsert)) {
      // A pulled message is dropped, the «+» popover closes.
      this.seqDraft = null;
      this.seqInsert = null;
      this.render();
      this.emit();
      return true;
    }
    if (event.key === "Escape") {
      if (this.interaction.kind === "draw") {
        this.cancelInteraction();
      } else if (this.tool !== "select") {
        this.tool = "select";
      } else {
        const picked =
          this.selectedSeq !== null || this.selectedMind !== null || this.selectedEr !== null;
        if (escapeAction(true, picked) === "exit") {
          this.exitDiagram();
          return true;
        }
        this.selectedSeq = null;
        this.selectedMind = null;
        this.selectedEr = null;
      }
      this.updateCursor();
      this.render();
      this.emit();
      return true;
    }
    if (node.type === "datamodel") {
      // Enter on a picked table: a new column, renamed in place; Enter or F2
      // on a picked column: it is renamed in place. Nothing picked: nothing.
      const pick = this.selectedEr;
      if (event.key === "Enter" || event.key === "F2") {
        event.preventDefault();
        if (pick && !pick.relation && pick.column) this.editErColumn();
        else if (pick && !pick.relation && event.key === "Enter") this.addErColumn();
        return true;
      }
      if (letter === "t") {
        event.preventDefault();
        if (!event.repeat) this.addErTable();
        return true;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        if (pick?.relation) this.removeErRelation(pick.relation);
        else if (pick?.column) this.removeErColumn(pick.table, pick.column);
        else if (pick) this.removeErTable(pick.table);
        return true;
      }
    }
    if (node.type === "mindmap") {
      if (this.mindKey(event)) return true;
      // Tab with nothing picked: a branch from the centre.
      if (event.key === "Tab" && !event.shiftKey) {
        event.preventDefault();
        this.addMindChild();
        return true;
      }
    }
    if (node.type === "sequence" && letter && !event.shiftKey && !event.altKey) {
      const action = {
        p: () => this.addParticipant(),
        m: () => this.addSeqMessage(),
        g: () => this.wrapSeq("alt"),
        n: () => this.addSeqNote(),
      }[letter];
      if (action) {
        event.preventDefault();
        if (!event.repeat) action();
        return true;
      }
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      const picked = this.selectedSeq;
      if (picked?.item || picked?.participant) {
        this.removeSeq((picked.item ?? picked.participant) as string);
      }
      return true;
    }
    // Enter or F2 on a picked message or participant: its words in place.
    const pickedSeq = node.type === "sequence" ? this.selectedSeq : null;
    if ((event.key === "Enter" || event.key === "F2") && pickedSeq) {
      event.preventDefault();
      if (pickedSeq.participant) this.startSeqLabel("participant", pickedSeq.participant);
      else if (pickedSeq.item) this.startSeqLabel("message", pickedSeq.item);
      return true;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      return true;
    }
    // Tools: the pointer and the sticker only; no shapes, no palette.
    if (letter === "/" || (event.shiftKey && letter === "a")) return true;
    const tool = letter ? TOOL_KEYS[letter] : undefined;
    if (tool) {
      if ((tool === "select" || tool === "sticker") && !event.repeat) this.setTool(tool);
      return true;
    }
    return false;
  }

  // The diagram being edited: a dashed frame round it (the ring at 70 %)
  // with its kind on a tag over the frame's top edge.
  private renderEditFrame(node: StyledNode & ShapeNode): void {
    const kind = node.type as DiagramKind;
    const { frame } = editFrame(this.screenBox(nodeBounds(node)));
    const corners = [
      { x: frame.x, y: frame.y },
      { x: frame.x + frame.width, y: frame.y },
      { x: frame.x + frame.width, y: frame.y + frame.height },
      { x: frame.x, y: frame.y + frame.height },
    ];
    const outline = { points: roundedPolygon(corners, EDIT_FRAME_RADIUS), closed: true };
    for (const dash of dashSegments(outline, [5, 4])) {
      this.overlay.poly(
        dash.flatMap((p) => [p.x, p.y]),
        false,
      );
    }
    this.overlay.stroke({ width: SELECTION_WIDTH, color: this.ring, alpha: 0.7 });
    const icon = 12;
    if (this.diagramTagKind !== kind) {
      this.diagramTagKind = kind;
      this.diagramTagText.text = DIAGRAM_INFO[kind].name;
      this.diagramTagIcon.clear();
      for (const path of parsePath(DIAGRAM_INFO[kind].icon)) {
        this.diagramTagIcon.poly(
          path.points.flatMap((p) => [(p.x * icon) / 24, (p.y * icon) / 24]),
          path.closed,
        );
      }
      this.diagramTagIcon.stroke({ width: 1.3, color: 0xffffff, join: "round", cap: "round" });
    }
    const text = this.diagramTagText;
    text.resolution = window.devicePixelRatio || 1;
    const pad = 7;
    const gap = 5;
    const width = pad + icon + gap + text.width + pad;
    this.diagramTagBg.clear().roundRect(0, 0, width, EDIT_TAG_HEIGHT, 5).fill({ color: this.ring });
    // Clear of the frames' names (drawn first, renderFrameLabels).
    const tag = editTagPlace(frame, width, [...this.frameLabelRects.values()]);
    this.diagramTagIcon.position.set(pad, (EDIT_TAG_HEIGHT - icon) / 2);
    text.position.set(pad + icon + gap, (EDIT_TAG_HEIGHT - text.height) / 2);
    this.diagramTag.position.set(Math.round(tag.x), Math.round(tag.y));
    this.diagramTag.visible = true;
  }

  // --- inserting diagrams, tables and blocks (the «+ Вставить» palette) ---

  // Where something new of `size` goes: on the frame holding the selection
  // (or the selected frame), else on the top-level frame under the middle of
  // the view, else on the page; in the free space there nearest the frame's
  // top-left corner (on the page, the middle of the view).
  private insertPlace(size: { width: number; height: number }): {
    at: Point;
    frame: (StyledNode & ShapeNode) | null;
  } {
    const view = this.visibleWorld();
    const centre = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
    const top = this.selectedNodes().at(-1);
    const holder = top?.type === "frame" ? top.id : top && this.tree.parent.get(top.id);
    let found = holder ? this.nodes.find((node) => node.id === holder) : undefined;
    if (found?.type !== "frame") {
      found = [...this.nodes]
        .reverse()
        .find(
          (node) =>
            node.type === "frame" &&
            !this.tree.parent.has(node.id) &&
            hitTest(node, centre, 0) &&
            !this.agentLocked(node.id),
        );
    }
    const frame = found?.type === "frame" ? found : null;
    const level = frame?.id ?? null;
    const obstacles = this.nodes
      .filter(
        (node) =>
          node.type !== "line" &&
          node.type !== "sticker" &&
          node.id !== level &&
          (this.tree.parent.get(node.id) ?? null) === level,
      )
      .map(nodeBounds);
    if (!frame) {
      return {
        at: freeSpot(
          size,
          obstacles,
          { x: centre.x - size.width / 2, y: centre.y - size.height / 2 },
          null,
        ),
        frame: null,
      };
    }
    const area = {
      x: frame.x + 32,
      y: frame.y + 48,
      width: frame.width - 64,
      height: frame.height - 80,
    };
    return { at: freeSpot(size, obstacles, area, area), frame };
  }

  // Where something new of `size` goes: centred on `drop` (a world point
  // something was dropped on; in the frame there), else `insertPlace`.
  private placeNew(
    size: { width: number; height: number },
    drop?: Point,
  ): { at: Point; frame: (StyledNode & ShapeNode) | null } {
    if (!drop) return this.insertPlace(size);
    const into = frameAt(this.nodes, this.tree, drop, this.agentLocks);
    const frame = this.nodes.find((node) => node.id === into);
    return {
      at: snapPoint({ x: drop.x - size.width / 2, y: drop.y - size.height / 2 }),
      frame: frame?.type === "frame" ? frame : null,
    };
  }

  // «Последовательность» / «Карта мыслей»: a new diagram with its starter
  // content (an empty sequence; a theme and three branches) where
  // `insertPlace` finds room (or where it was dropped), selected and brought
  // into view.
  insertDiagram(kind: DiagramKind, drop?: Point): void {
    if (!this.ready || this.locked) return;
    const content =
      kind === "sequence"
        ? { sequence: starterSequence() }
        : kind === "datamodel"
          ? { er: starterEr() }
          : { mindmap: parseMindmap({ root: starterMindmap() }) };
    const origin = { x: 0, y: 0 };
    const laid =
      kind === "sequence"
        ? layoutSequence(content.sequence as SequenceSettings, origin)
        : kind === "datamodel"
          ? layoutEr(content.er as ErSettings, origin)
          : layoutMindmap(content.mindmap as MindmapSettings, origin);
    const size = { width: laid.width, height: laid.height };
    const { at, frame } = this.placeNew(size, drop);
    this.history?.step();
    const id = crypto.randomUUID();
    this.doc.transact(() => {
      addNode(
        this.doc,
        {
          type: kind,
          ...at,
          ...size,
          ...(frame && { parent: frame.id }),
          ...content,
          text: DIAGRAM_INFO[kind].name,
        },
        id,
      );
      if (frame) this.growFrame({ ...frame, id, x: at.x, y: at.y, parent: frame.id }, size);
    });
    this.context = [];
    this.reveal([id]);
    // Opened straight away (its items picked and added in its own mode).
    this.enterDiagram(id);
  }

  // «Шаблоны проекта»: a copy of one of the project's diagrams (templates.ts
  // `templateCopy`) where `placeNew` finds room (or where it was dropped),
  // one undo step, selected and brought into view — not opened. Its id, or
  // null when the page takes no edits.
  insertTemplate(copy: TemplateCopy, drop?: Point): string | null {
    if (!this.ready || this.locked) return null;
    const size = { width: copy.width, height: copy.height };
    const { at, frame } = this.placeNew(size, drop);
    this.history?.step();
    const id = crypto.randomUUID();
    this.doc.transact(() => {
      addNode(this.doc, { ...copy, ...at, ...(frame && { parent: frame.id }) } as NewNode, id);
      if (frame) this.growFrame({ ...frame, id, x: at.x, y: at.y, parent: frame.id }, size);
    });
    if (this.diagramEditing) this.exitDiagram();
    this.tool = "select";
    this.context = [];
    this.selectedIds = [id];
    this.reveal([id]);
    this.render();
    this.emit();
    return id;
  }

  // «Превратить» (convert.ts): the selected blocks as a sequence diagram or a
  // mind map, on the frame holding them right of (else below) them; the
  // blocks stay. The diagram is selected, not opened; one undo step. (A data
  // model is made of table blocks only, and there are none any more.)
  convertSelection(kind: DiagramKind): void {
    if (!this.ready || this.locked || this.diagramEditing || kind === "datamodel") return;
    const blocks = convertibleBlocks(this.selectedNodes());
    if (convertBlocked(kind, blocks.length)) return;
    const lines = this.nodes.filter((node) => node.type === "line");
    const content =
      kind === "sequence"
        ? { sequence: blocksToSequence(blocks, lines) }
        : { mindmap: blocksToMindmap(blocks, lines) };
    const laid = content.sequence
      ? layoutSequence(content.sequence, { x: 0, y: 0 })
      : layoutMindmap(content.mindmap as MindmapSettings, { x: 0, y: 0 });
    const size = { width: laid.width, height: laid.height };
    const level = sharedFrame(
      blocks.map((block) => block.id),
      (id) => ancestors(this.tree, id),
    );
    const found = level ? this.nodes.find((node) => node.id === level) : undefined;
    const frame = found?.type === "frame" ? found : null;
    const around = unionBounds(blocks.map(nodeBounds)) as Box;
    const at = besideSpot(size, around, this.levelBoxes(level), frame && sheetArea(frame));
    this.history?.step();
    const id = crypto.randomUUID();
    this.doc.transact(() => {
      addNode(
        this.doc,
        {
          type: kind,
          ...at,
          ...size,
          ...(frame && { parent: frame.id }),
          ...content,
          text: DIAGRAM_INFO[kind].name,
        },
        id,
      );
      if (frame) this.growFrame({ ...frame, id, x: at.x, y: at.y, parent: frame.id }, size);
    });
    this.tool = "select";
    this.context = [];
    this.selectedIds = [id];
    this.reveal([id]);
    this.render();
    this.emit();
  }

  // The boxes of what lies right in frame `level` (null: on the page) —
  // what something new put there keeps clear of.
  private levelBoxes(level: string | null): Box[] {
    return this.nodes
      .filter(
        (node) =>
          node.type !== "line" &&
          node.type !== "sticker" &&
          node.id !== level &&
          (this.tree.parent.get(node.id) ?? null) === level,
      )
      .map(nodeBounds);
  }

  // --- references ---

  private deleteUsed: { names: string[]; referrers: Referrer[] } | null = null;

  cancelDelete(): void {
    this.deleteUsed = null;
    this.emit();
  }

  // ↗ on a referrer in «Удалить …?»: nothing is deleted; it is selected and
  // brought into view instead.
  showReferrer(id: string): void {
    this.deleteUsed = null;
    this.selectIds([id]);
    this.reveal([id]);
  }

  // «Дублировать как ссылку»: beside each selected block, a block that
  // shows its name, form and icons (and follows them).
  duplicateAsRef(): void {
    if (this.locked) return;
    const blocks = this.selectedNodes().filter(
      (node): node is StyledNode & ShapeNode => node.type !== "line" && canRefer(node) && !node.ref,
    );
    if (blocks.length === 0) return;
    this.history?.step();
    const ids = blocks.map((block) => {
      const parent = this.tree.parent.get(block.id);
      return addNode(this.doc, {
        type: block.type,
        ...(block.kind && { kind: block.kind }),
        ...snapPoint({ x: block.x + block.width + 64, y: block.y }),
        width: block.width,
        height: block.height,
        ...(parent && { parent }),
        ref: block.id,
        style: block.style,
        text: block.text,
      });
    });
    this.selectedIds = ids;
    this.render();
    this.emit();
  }

  // «Отвязать от блока»: the selected reference keeps what it shows, as its own.
  unlinkRef(): void {
    const node = this.selectedNode();
    if (!node || node.type === "line" || !node.ref || this.locked) return;
    this.history?.step();
    writeNodeFields(this.doc, node.id, localCopy(node));
  }

  // --- project components (components.ts) ---

  // The project's components, which instances show (from the page's list).
  private components: ComponentIndex = new Map();
  // Set by an optimistic change of `components` until the scene is derived
  // again (followMaster: a write equal to what is stored derives nothing).
  private componentsChanged = false;
  // Master fields edited through instances, not yet handed to the page
  // (pushMasters): by component.
  private masterEdits = new Map<string, Record<string, unknown>>();

  // The page's list of components (read again on focus, every 30 s and after
  // this tab's own writes): instances show their masters from it.
  setComponents(components: ComponentIndex): void {
    this.components = components;
    if (this.ready) this.sync();
  }

  // What the panel says of an instance (null: not one).
  private componentInfo(node: StyledNode): Selection["component"] {
    const id = instanceOf(node);
    if (!id) return null;
    const component = this.components.get(id);
    return {
      id,
      name: component?.name ?? layerName(node),
      deleted: !component,
      count: instanceCount(this.nodes, id),
    };
  }

  // «Сохранить как компонент»: the selected block as it is shown (null: not
  // a single block that can be one).
  componentSource(): (StyledNode & ShapeNode) | null {
    const [id, ...rest] = this.selectedIds;
    const node = id && rest.length === 0 ? this.byId.get(id) : undefined;
    return node && canSaveAsComponent(node) && !this.locked
      ? (node as StyledNode & ShapeNode)
      : null;
  }

  // A block becomes an instance of `component` (its master written into the
  // component's document by the page already): one undo step; its id, box,
  // parent and style stay, the master's fields are cached in it. The
  // component joins the list at once (the page's list follows). False when
  // the block is gone or the page takes no edits.
  makeInstance(id: string, component: ProjectComponent): boolean {
    const node = this.byId.get(id);
    const master = component.master;
    if (!node || node.type === "line" || !master || this.locked) return false;
    this.components = new Map(this.components).set(component.id, component);
    this.componentsChanged = true;
    this.history?.step();
    writeNodeFields(this.doc, id, {
      componentRef: component.id,
      ref: null,
      ...masterFields(master),
    });
    if (this.componentsChanged) this.sync();
    return true;
  }

  // A component from the palette or the sidebar: an instance in its master's
  // size and style, where `insertPlace` finds room or centred where it was
  // dropped (as insertBlock), selected. Its id; null when it cannot be.
  insertComponent(componentId: string, drop?: Point): string | null {
    const master = this.components.get(componentId)?.master;
    if (!this.ready || this.locked || this.diagramEditing || !master) return null;
    const { width, height } = master;
    const { at, frame } = this.placeNew({ width, height }, drop);
    const parent = drop
      ? holderAt(this.nodes, this.tree, drop, this.agentLocks)
      : (frame?.id ?? null);
    this.finishEditing();
    this.history?.step();
    const id = crypto.randomUUID();
    const { type, kind, text, rich, icons, iconLooks } = masterFields(master);
    this.doc.transact(() => {
      addNode(
        this.doc,
        {
          type,
          ...(kind ? { kind } : {}),
          ...at,
          width,
          height,
          ...(parent && { parent }),
          componentRef: componentId,
          ...(Array.isArray(icons) && { icons }),
          ...(iconLooks ? { iconLooks } : {}),
          ...(Array.isArray(rich) && { rich }),
          style: master.style,
          text: String(text),
        } as NewNode,
        id,
      );
      if (frame && parent === frame.id) {
        this.growFrame({ ...frame, id, ...at, parent: frame.id }, { width, height });
      }
    });
    this.tool = "select";
    this.context = [];
    this.selectedIds = [id];
    this.reveal([id]);
    this.render();
    this.emit();
    return id;
  }

  // «Отвязать от компонента»: the selected instance becomes a plain block
  // with what it shows now, as its own.
  unlinkComponent(): void {
    const node = this.selectedNode();
    if (!node || !instanceOf(node) || this.locked) return;
    this.history?.step();
    writeNodeFields(this.doc, node.id, { componentRef: null, ...masterFields(node) });
  }

  // Before a component is deleted from this page: its instances here keep
  // what they show now as their cached copy (one undo step; they stay its
  // instances, showing that copy once it is gone).
  keepInstanceCopies(componentId: string): void {
    const instances = this.nodes.filter((node) => instanceOf(node) === componentId);
    if (instances.length === 0 || this.locked) return;
    this.history?.step();
    this.doc.transact(() => {
      for (const node of instances) writeNodeFields(this.doc, node.id, masterFields(node));
    });
  }

  // An edit of a block's form, words or icons (`patch`, before it is written
  // to the block): when the block is an instance of a listed component, its
  // master changes too — shown at once (optimistic) and handed to the page
  // by pushMasters. The block's own write keeps its cached copy current.
  private followMaster(node: StyledNode, patch: Record<string, unknown>): void {
    const id = instanceOf(node);
    const component = id ? this.components.get(id) : undefined;
    const fields = masterPatch(patch);
    if (!id || !component || Object.keys(fields).length === 0) return;
    this.components = new Map(this.components).set(id, patchComponent(component, fields));
    this.componentsChanged = true;
    this.masterEdits.set(id, { ...this.masterEdits.get(id), ...fields });
  }

  // Hands the masters edited through instances to the page, once each, with
  // a notice that an undo here does not undo them. While words are typed,
  // at the end of editing.
  private pushMasters(): void {
    if (this.componentsChanged) this.sync();
    if (this.masterEdits.size === 0 || this.textarea) return;
    const edits = [...this.masterEdits];
    this.masterEdits.clear();
    for (const [id, patch] of edits) this.options.onComponentEdit?.(id, patch);
  }

  // The smart block's rows for the typed name: the project's components,
  // then the catalog (smart-block.ts). Only components with a master: the
  // others have nothing to show yet.
  smartChoicesFor(text: string): SmartOption[] {
    return smartChoices(
      text,
      [...this.components.values()].filter((component) => component.master),
    );
  }

  // --- containers ---

  // What the next container drawn gets (the panel's «Новый контейнер»):
  // «Захватить блоки» and its settings — this editor's, not the page's.
  private newContainer: { capture: boolean; settings: ContainerSettings } = {
    capture: true,
    settings: parseContainer(null),
  };

  // The panel's «Новый контейнер» changed: capture, or a setting.
  setNewContainer(patch: ContainerPatch & { capture?: boolean }): void {
    const { capture, ...settings } = patch;
    this.newContainer = {
      capture: capture ?? this.newContainer.capture,
      settings: patchContainer(this.newContainer.settings, settings),
    };
    this.render();
    this.emit();
  }

  // The selected container's settings or name changed (a new layout, zone
  // or weight is laid out by `settleLayouts`).
  setContainer(patch: ContainerPatch): void {
    if (this.locked) return;
    const node = this.selectedNodes().find((item) => item.type === "container");
    if (node?.type !== "container") return;
    this.history?.step(`container:${Object.keys(patch).join(",")}`);
    this.doc.transact(() => {
      updateNode(this.doc, node.id, {
        container: patchContainer(parseContainer(node.container), patch),
      });
      if (patch.name !== undefined) {
        updateNodeText(this.doc, node.id, patch.name.replace(/\s*\n\s*/g, " ").slice(0, 160));
      }
    });
  }

  // Shows (or hides) what «В контейнер» would make, while the pointer is
  // over its button (the design's 4.2).
  previewWrap(on: boolean): void {
    if (this.wrapPreview === on) return;
    this.wrapPreview = on;
    this.render();
  }

  // The container «В контейнер» would make (the design's 4.2): its box in
  // the new container's tint over the blocks it would take, dashed in its
  // colour, «Новый контейнер · ⌥⌘G» in its corner where its name will be.
  private renderWrapPreview(): void {
    this.wrapTag.visible = false;
    if (!this.wrapPreview || this.locked || this.interaction.kind !== "idle") return;
    const plan = wrapPlan(this.nodes, this.tree, this.selectedIds);
    if (!plan || "notice" in plan) return;
    const color = resolveColor(DEFAULT_CONTAINER_COLOR, false);
    const b = this.screenBox(plan.box);
    this.overlay
      .roundRect(b.x, b.y, b.width, b.height, 7)
      .fill({ color: mixRgb(color, 0xffffff, 0.8), alpha: 0.55 });
    this.dashScreenBox(plan.box, 0, 7, color, 1.5);
    this.wrapTag.style.fill = resolveColor(containerInk(DEFAULT_CONTAINER_COLOR), false);
    this.wrapTag.resolution = window.devicePixelRatio || 1;
    this.wrapTag.position.set(Math.round(b.x + 8), Math.round(b.y + 7));
    this.wrapTag.visible = true;
  }

  // The box «В контейнер» would make, on screen (the selection's mini bar
  // sits over it, so the preview never runs under the bar); null when the
  // selection cannot go into one.
  wrapScreenBox(): Box | null {
    const plan = wrapPlan(this.nodes, this.tree, this.selectedIds);
    return plan && !("notice" in plan) ? this.screenBox(plan.box) : null;
  }

  // «В контейнер» (⌘/Ctrl+Alt+G): the selected blocks — a group's too — in
  // a new container round them, in the holder they share (inside their
  // container when they are in one), right under the first of them; they
  // leave their groups. False (with a notice) when they cannot go together.
  wrapInContainer(): boolean {
    this.wrapPreview = false;
    if (this.locked) return false;
    const plan = wrapPlan(this.nodes, this.tree, this.selectedIds);
    if (!plan) return false;
    if ("notice" in plan) {
      this.options.onNotice?.(plan.notice);
      return false;
    }
    const id = crypto.randomUUID();
    const members = new Set(plan.members);
    this.history?.step();
    this.doc.transact(() => {
      addNode(
        this.doc,
        {
          type: "container",
          ...plan.box,
          parent: plan.parent,
          container: parseContainer(null),
          text: "Контейнер",
        },
        id,
      );
      for (const member of plan.members) updateNode(this.doc, member, { parent: id, groups: [] });
      const order = readNodes(this.doc).map((node) => node.id);
      const first = order.findIndex((other) => members.has(other));
      setOrder(this.doc, [
        ...order.slice(0, first).filter((other) => other !== id),
        id,
        ...order.slice(first).filter((other) => other !== id),
      ]);
    });
    this.selectedIds = [id];
    this.context = [];
    this.render();
    this.emit();
    return true;
  }

  // «Вложенный контейнер»: a new container in the selected one — under its
  // last row for «Ряды» (it grows by the row), else in its upper half (a
  // treemap places it itself).
  addChildContainer(): void {
    if (this.locked) return;
    const parent = this.selectedNodes().find((node) => node.type === "container");
    if (parent?.type !== "container") return;
    const place = childContainerBox(this.nodes, this.tree, parent);
    if (!place) return;
    const rows = parseContainer(parent.container).layout === "rows";
    const id = crypto.randomUUID();
    this.history?.step();
    this.doc.transact(() => {
      if (place.grow > 0) updateNode(this.doc, parent.id, { height: parent.height + place.grow });
      addNode(
        this.doc,
        {
          type: "container",
          ...place.box,
          parent: parent.id,
          container: parseContainer(null),
          text: rows
            ? `Ряд ${containerRows(this.nodes, this.tree, parent.id).length + 1}`
            : "Контейнер",
        },
        id,
      );
    });
    this.selectedIds = [id];
    this.render();
    this.emit();
  }

  // «Убрать контейнер, оставить блоки»: what it holds goes to its holder,
  // where it is.
  releaseContainer(): void {
    if (this.locked) return;
    const node = this.selectedNodes().find((item) => item.type === "container");
    if (node?.type !== "container") return;
    const holder = this.tree.parent.get(node.id) ?? null;
    const ids = (this.tree.children.get(node.id) ?? []).filter(
      (id) => this.nodes.find((item) => item.id === id)?.type !== "line",
    );
    this.history?.step();
    this.doc.transact(() => {
      for (const id of ids) updateNode(this.doc, id, { parent: holder });
      deleteNode(this.doc, node.id);
    });
    this.selectedIds = ids;
    this.render();
    this.emit();
  }

  // A row of a «Ряды» container one place up (-1) or down (1), with its
  // content; the rows it passes move the other way.
  moveRow(row: string, by: -1 | 1): void {
    const rows = this.tree.parent.get(row);
    if (this.locked || !rows) return;
    const patches = moveRowPatches(this.nodes, this.tree, rows, row, by);
    if (!patches) return;
    this.history?.step();
    this.writeLayout(patches);
  }

  // Writes what a layout says (`settling`: as the editor's own settling).
  private writeLayout(
    patches: ReadonlyMap<string, ContainerGeometryPatch>,
    settling = false,
  ): void {
    this.doc.transact((transaction) => {
      if (settling) transaction.meta.set(SETTLING, true);
      for (const [id, patch] of patches) updateNode(this.doc, id, patch);
    });
  }

  // Laid-out containers («Ряды», «Тримап») are stored where their layout
  // puts them (container.ts), written by the editor making the change:
  // after each of its own transactions (observeNodes), in the same undo
  // step, and when a drag ends — not during one, so a row being dragged is
  // not pulled back under the pointer. Never after a change from elsewhere,
  // the history's or its own settling: what a merge of concurrent edits
  // leaves off its layout stays drawn as stored until the next edit on the
  // page settles it, so two editors never write each other's fixes back
  // and forth.
  // Only the layouts its changes touched (`unsettled`) are settled, so
  // opening a page, or an edit elsewhere on it, writes none.
  private settleLayouts(): void {
    const scope = this.unsettled;
    this.unsettled = new Set();
    if (this.locked || scope.size === 0) return;
    const patches = containerLayoutPatches(this.nodes, this.tree, new Map(), scope);
    if (patches.size > 0) this.writeLayout(patches, true);
  }

  // Whether a transaction's container layouts are this editor's to settle.
  private owns(transaction: Y.Transaction): boolean {
    return (
      transaction.local &&
      !transaction.meta.has(SETTLING) &&
      !(transaction.origin instanceof Y.UndoManager)
    );
  }

  // The panel's «Новый контейнер» while the container tool is on.
  private newContainerState(): EditorState["newContainer"] {
    if (this.tool !== "container") return null;
    const drawing = this.interaction.kind === "draw" ? this.draftNode(this.interaction) : null;
    return {
      ...this.newContainer,
      size:
        drawing && drawing.type !== "line"
          ? { width: drawing.width, height: drawing.height }
          : null,
    };
  }

  // The selected container's panel: its settings, rows, place and counts.
  private containerState(node: StyledNode & ShapeNode): ContainerInfo {
    return containerInfo(
      this.nodes,
      this.tree,
      node.id,
      this.containers.crossings.get(node.id) ?? 0,
    );
  }

  // A selected «Ряды» container's (or row's) row edge near `world`.
  private rowEdge(world: Point): ReturnType<typeof rowEdgeAt> {
    if (this.locked || this.selectedIds.length !== 1) return null;
    return rowEdgeAt(
      this.nodes,
      this.tree,
      this.selectedIds[0] as string,
      world,
      5 / this.camera.zoom,
    );
  }

  // --- security zones ---

  // «Добавить зону безопасности» / «Обвести зоной безопасности»: a container
  // with the «Внутренний контур» zone — round the selected blocks (they go
  // into it), or empty in the selected frame —, behind what is on its level.
  addZone(): void {
    if (this.locked) return;
    const selected = this.selectedNodes();
    const frame = selected.length === 1 && selected[0]?.type === "frame" ? selected[0] : null;
    const zone = { zone: "internal" as const, border: "dashed" as const };
    if (!frame) {
      if (this.wrapInContainer()) {
        const id = this.selectedIds[0] as string;
        const node = readNodes(this.doc).find((other) => other.id === id);
        if (node?.type !== "container") return;
        this.doc.transact(() => {
          updateNode(this.doc, id, {
            container: patchContainer(parseContainer(node.container), zone),
          });
          updateNodeText(this.doc, id, ZONE_NAMES.internal);
        });
      }
      return;
    }
    const id = crypto.randomUUID();
    const start = snapPoint({ x: frame.x + 48, y: frame.y + 64 });
    this.history?.step();
    this.doc.transact(() => {
      addNode(
        this.doc,
        {
          type: "container",
          ...start,
          width: 480,
          height: 320,
          parent: frame.id,
          container: patchContainer(parseContainer(null), zone),
          text: ZONE_NAMES.internal,
        },
        id,
      );
      setOrder(this.doc, [
        id,
        ...readNodes(this.doc).flatMap((node) => (node.id === id ? [] : [node.id])),
      ]);
    });
    this.selectedIds = [id];
    this.render();
    this.emit();
  }

  // «Добавить дорожки»: a «Ряды» container with three rows across the
  // selected frame (or on the page), behind what is on its level; the
  // frame's blocks lying in a row whole go into it.
  addLanes(): void {
    if (this.locked) return;
    const frame = this.selectedNodes().find((node) => node.type === "frame");
    const at =
      frame && frame.type === "frame"
        ? snapPoint({ x: frame.x + 32, y: frame.y + 64 })
        : snapPoint(screenToWorld(this.camera, { x: 80, y: 80 }));
    const width = snap(frame && frame.type === "frame" ? Math.max(320, frame.width - 64) : 960);
    const lanes = newLanes(at, width, GRID * 8, 3);
    const id = crypto.randomUUID();
    this.history?.step();
    this.doc.transact(() => {
      addNode(
        this.doc,
        {
          type: "container",
          ...lanes.box,
          parent: frame?.id,
          container: parseContainer({ layout: "rows" }),
          text: "Дорожки",
        },
        id,
      );
      for (const [n, box] of lanes.rows.entries()) {
        const row = crypto.randomUUID();
        addNode(
          this.doc,
          {
            type: "container",
            ...box,
            parent: id,
            container: parseContainer(null),
            text: `Дорожка ${n + 1}`,
          },
          row,
        );
        for (const member of capturedChildren(this.nodes, this.tree, box, frame?.id ?? null)) {
          updateNode(this.doc, member, { parent: row });
        }
      }
      setOrder(this.doc, [
        id,
        ...readNodes(this.doc).flatMap((node) => (node.id === id ? [] : [node.id])),
      ]);
    });
    this.selectedIds = [id];
    this.render();
    this.emit();
  }

  // --- steps ---

  // The steps on the frame a node is in (or on the page).
  private stepsAround(node: StyledNode): string[] {
    const frame = ancestors(this.tree, node.id).at(-1);
    return [
      ...new Set(
        this.nodes
          .filter(
            (other) =>
              other.step &&
              (frame
                ? ancestors(this.tree, other.id).includes(frame) || other.id === frame
                : !this.tree.parent.has(other.id)),
          )
          .map((other) => other.step as string),
      ),
    ];
  }

  // The selected line's or block's step number (empty: none).
  setStep(step: string): void {
    const node = this.selectedNode();
    if (!node || this.locked) return;
    const value = parseStep(step);
    this.history?.step("step");
    updateNode(this.doc, node.id, { step: value } as GeometryPatch);
  }

  // «Добавить описание шагов»: the list under the frame's content.
  addSteps(frameId: string): void {
    const frame = this.nodes.find((node) => node.id === frameId);
    if (frame?.type !== "frame" || this.locked) return;
    const id = crypto.randomUUID();
    this.history?.step();
    addNode(
      this.doc,
      {
        type: "steps",
        ...snapPoint({ x: frame.x + 32, y: frame.y + frame.height - 160 }),
        width: 448,
        height: 96,
        parent: frame.id,
        steps: {},
      },
      id,
    );
    this.selectedIds = [id];
    this.render();
    this.emit();
  }

  // A step's words in the selected list (empty: none).
  setStepText(step: string, text: string): void {
    const node = this.selectedNodes().find((candidate) => candidate.type === "steps");
    if (node?.type !== "steps" || this.locked) return;
    const descriptions = { ...(node.steps?.descriptions ?? {}) };
    if (text.trim()) descriptions[step] = text.trim();
    else delete descriptions[step];
    this.history?.step(`steps:${step}`);
    updateNode(this.doc, node.id, { steps: { descriptions } });
  }

  // --- stamps ---

  private projectName = "";
  // The project's pages with their sheets (top-level frames, from their
  // thumbnails), and this page's id.
  private projectPages: { id: string; frames: ({ id: string; name: string } & MaybePlaced)[] }[] =
    [];
  private pageId = "";

  // The project's name and sheets (stamps' numbers, links between sheets).
  setProjectInfo(info: {
    name: string;
    pageId: string;
    pages: { id: string; frames: ({ id: string; name: string } & MaybePlaced)[] }[];
  }): void {
    this.projectName = info.name;
    if (info.pageId !== this.pageId) {
      this.pageId = info.pageId;
      this.elsewhere = blockIndex(this.elsewhereData, this.here);
    }
    this.projectPages = info.pages;
    this.render();
    this.emit();
  }

  // This page's id (null until the project's info came).
  private get here(): string | null {
    return this.pageId || null;
  }

  // The project's block index (shared/page-blocks.ts, `useProjectBlocks`)
  // and the other pages' blocks in it (participant-links.ts): what
  // participants standing for blocks of other pages show. Read only — no
  // other page's document is opened and nothing is written back.
  private elsewhereData: readonly ProjectPageBlocks[] | undefined;
  private elsewhere: BlockIndex = NO_INDEX;

  // The block index came or changed (refetched on focus and every 30 s).
  setProjectBlocks(pages: readonly ProjectPageBlocks[] | undefined): void {
    if (pages === this.elsewhereData) return;
    this.elsewhereData = pages;
    this.elsewhere = blockIndex(pages, this.here);
    this.render();
    this.emit();
  }

  // Every sheet of the project, this page's as they are now.
  sheets(): SheetRef[] {
    const live = this.nodes
      .filter(
        (node): node is StyledNode & ShapeNode =>
          node.type === "frame" && !this.tree.parent.has(node.id),
      )
      .map((frame) => ({
        id: frame.id,
        name: frame.text.trim().split("\n")[0] || "Фрейм",
        x: frame.x,
        y: frame.y,
        width: frame.width,
        height: frame.height,
      }));
    return projectSheets(this.projectPages, this.pageId, live);
  }

  // The top-level frame (the sheet) a frame is, or is in.
  private sheetFrame(id: string): (StyledNode & ShapeNode) | null {
    const top = ancestors(this.tree, id).at(-1) ?? id;
    const frame = this.nodes.find((node) => node.id === top);
    return frame?.type === "frame" ? frame : null;
  }

  // What a frame's stamp shows: its fields, the frame's and the project's
  // names where it has none, the sheet's number.
  private stampValuesOf(frame: StyledNode & ShapeNode): StampValues {
    const sheet = this.sheetFrame(frame.id);
    const sheets = this.sheets();
    const at = sheet ? sheets.find((ref) => ref.frameId === sheet.id) : undefined;
    return stampValues(frame.stamp ?? {}, {
      title: frame.text.trim().split("\n")[0] ?? "",
      project: this.projectName,
      sheet: at ? { n: at.n, of: sheets.length } : null,
    });
  }

  // The page's top-level frames, in z-order.
  private sheetFrames(): (StyledNode & ShapeNode)[] {
    return this.nodes.filter(
      (node): node is StyledNode & ShapeNode =>
        node.type === "frame" && !this.tree.parent.has(node.id),
    );
  }

  // The legend a frame shows: its own, or — a sheet without one — the one
  // shown on every sheet («На каждом листе»), with the frame's own rows.
  private legendOf(frame: StyledNode & ShapeNode): {
    settings: LegendSettings;
    from: string | null;
  } | null {
    if (frame.legend) return { settings: frame.legend, from: null };
    if (this.tree.parent.has(frame.id)) return null;
    const repeated = repeatedLegend(this.sheetFrames());
    return repeated && repeated.from !== frame.id
      ? { settings: repeated.settings, from: repeated.from }
      : null;
  }

  // How a frame is drawn as a sheet: its print margins (their band tinted
  // while its bounds are shown, on the canvas only), its stamp and legend.
  // Undefined when there is nothing of it to draw.
  private sheetDraw(node: StyledNode, onCanvas: boolean): SheetDraw | undefined {
    if (node.type !== "frame") return undefined;
    const legend = this.legendOf(node);
    // «Показывать границы листа» shows the print margins, else the default
    // ones (the design's 5.3: «поля 10 мм» with «Поля печати» off).
    const band =
      onCanvas && node.sheetBounds ? mmToPx(node.printMargins ?? PRINT_MARGINS.default) : 0;
    if (!node.stamp && !legend && band === 0) return undefined;
    return {
      inset: node.printMargins ? mmToPx(node.printMargins) : 0,
      band,
      stamp: node.stamp
        ? { ...this.stampValuesOf(node), line: !!node.stamp.line, corner: node.stamp.corner }
        : null,
      legend: legend
        ? {
            rows: legendRows(legend.settings, this.gatherLegend(node.id)),
            brief: legend.settings.view === "brief",
            corner: legend.settings.corner,
          }
        : null,
    };
  }

  // The panel's view of the topmost selected frame as a sheet.
  private sheetState(frame: StyledNode & ShapeNode): SheetState {
    const legend = this.legendOf(frame);
    const from = legend?.from ? this.nodes.find((node) => node.id === legend.from) : undefined;
    return {
      format: frame.format ?? "custom",
      orientation: frameOrientation(frame),
      width: frame.width,
      height: frame.height,
      bounds: !!frame.sheetBounds,
      margins: frame.printMargins ?? null,
      decor: !this.tree.parent.has(frame.id),
      stamp: frame.stamp ? { fields: frame.stamp, values: this.stampValuesOf(frame) } : null,
      legend: frame.legend ? { settings: frame.legend, rows: this.gatherLegend(frame.id) } : null,
      repeated: from ? layerName(from) : null,
      part: this.selectedSheetPart()?.part ?? null,
    };
  }

  // --- a sheet's stamp and legend picked on their own (the design's 5.4) ---

  // The part picked: it holds while its frame alone is selected and still
  // has it (its own legend: one repeated from another sheet is not).
  private sheetPart: { frame: string; part: SheetPart } | null = null;

  private selectedSheetPart(): { frame: StyledNode & ShapeNode; part: SheetPart } | null {
    const picked = this.sheetPart;
    if (!picked || this.selectedIds.length !== 1 || this.selectedIds[0] !== picked.frame) {
      return null;
    }
    const frame = this.nodes.find((node) => node.id === picked.frame);
    if (frame?.type !== "frame" || !frame[picked.part]) return null;
    return { frame, part: picked.part };
  }

  // The outline's «Легенда» / «Штамп» row: that part of the sheet picked on
  // its own, as a press on it does, and brought into view.
  selectSheetPart(frame: string, part: SheetPart): void {
    const node = this.nodes.find((other) => other.id === frame);
    if (node?.type !== "frame" || !node[part]) return;
    this.finishEditing();
    this.selectedIds = [frame];
    this.context = [];
    this.sheetPart = { frame, part };
    this.render();
    const box = this.sheetPartBox();
    if (box) this.revealBox(box, {});
    this.emit();
  }

  // The picked part's box on the sheet (world), as last drawn.
  private sheetPartBox(): Box | null {
    const picked = this.selectedSheetPart();
    return (picked && this.shapes.get(picked.frame.id)?.sheetParts[picked.part]) ?? null;
  }

  // Delete on a picked part switches it off (one undo step).
  private deleteSheetPart(part: SheetPart): void {
    this.sheetPart = null;
    if (part === "stamp") this.setFrameStamp(false);
    else this.setFrameLegend(false);
  }

  // The selected frames (sheets).
  private selectedFrames(): (StyledNode & ShapeNode)[] {
    return this.selectedNodes().filter(
      (node): node is StyledNode & ShapeNode => node.type === "frame",
    );
  }

  // Writes a patch into each selected frame (one undo step; repeated
  // changes of the same setting merge).
  private writeFrames(
    key: string,
    patch: (frame: StyledNode & ShapeNode) => Record<string, unknown> | null,
  ): void {
    const frames = this.selectedFrames();
    if (frames.length === 0 || this.locked) return;
    this.history?.step(key);
    this.doc.transact(() => {
      for (const frame of frames) {
        const fields = patch(frame);
        if (fields) writeNodeFields(this.doc, frame.id, fields);
      }
    });
  }

  // «Формат»: the format's size from the frame's top-left corner, in the
  // frame's orientation; «Свой размер» keeps the size.
  setFrameFormat(format: SheetFormat): void {
    this.writeFrames("frame:format", (frame) => formatPatch(frame, format));
  }

  // «Ориентация»: the sheet turned (its sides swapped).
  setFrameOrientation(orientation: Orientation): void {
    this.writeFrames("frame:orientation", (frame) => orientationPatch(frame, orientation));
  }

  // «Размер» typed: the frame no longer follows its format.
  setFrameSize(size: { width?: number; height?: number }): void {
    const sized = (value: number) => Math.max(GRID, Math.min(100_000, Math.round(value)));
    this.writeFrames("frame:size", (frame) => {
      const width = size.width === undefined ? frame.width : sized(size.width);
      const height = size.height === undefined ? frame.height : sized(size.height);
      if (width === frame.width && height === frame.height) return null;
      return { width, height, ...resizedFormat(frame) };
    });
  }

  // «Показывать границы листа».
  setSheetBounds(on: boolean): void {
    this.writeFrames("frame:bounds", () => ({ sheetBounds: on ? true : null }));
  }

  // «Поля печати»: on (10 mm unless a size is given), a size, or off (null).
  setPrintMargins(mm: number | null): void {
    const margins =
      mm === null
        ? null
        : Math.min(
            PRINT_MARGINS.max,
            Math.max(PRINT_MARGINS.min, Math.round(mm / PRINT_MARGINS.step) * PRINT_MARGINS.step),
          );
    this.writeFrames("frame:margins", () => ({ printMargins: margins }));
  }

  // «Штамп» on: a full one in the bottom-right corner, dated today, written
  // by me, a draft; off: gone.
  setFrameStamp(on: boolean): void {
    const today = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    this.writeFrames("frame:stamp", (frame) => {
      if (!on) return frame.stamp ? { stamp: null } : null;
      if (frame.stamp) return null;
      const stamp: FrameStamp = {
        corner: "right",
        status: "draft",
        date: `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`,
        ...(this.me?.name && { author: this.me.name }),
      };
      return { stamp };
    });
  }

  // The selected frame's stamp changed: its corner, «Строка», its fields (an
  // empty one goes back to its default).
  setStamp(
    patch: Partial<Record<keyof StampFields, string | boolean | undefined>> & {
      corner?: SheetCorner;
    },
  ): void {
    this.writeFrames(`stamp:${Object.keys(patch).join(",")}`, (frame) => {
      if (!frame.stamp) return null;
      const fields = { ...frame.stamp, ...patch } as Record<string, unknown>;
      for (const [key, value] of Object.entries(fields)) {
        if (value === undefined || value === "" || value === false) delete fields[key];
      }
      return { stamp: parseFrameStamp(fields) };
    });
  }

  // «Легенда» on (in the bottom-left corner, gathering by itself) or off.
  setFrameLegend(on: boolean): void {
    this.writeFrames("frame:legend", (frame) => {
      if (!on) return frame.legend ? { legend: null } : null;
      return frame.legend ? null : { legend: { corner: "left" } };
    });
  }

  // The selected frame's legend changed. «Собирать автоматически» off
  // freezes the rows it shows now; on again, it follows the frame.
  setLegend(patch: {
    corner?: SheetCorner;
    brief?: boolean;
    hidden?: string[];
    auto?: boolean;
    repeat?: boolean;
  }): void {
    this.writeFrames(`legend:${Object.keys(patch).join(",")}`, (frame) => {
      if (!frame.legend) return null;
      const settings: LegendSettings = { ...frame.legend };
      if (patch.corner) settings.corner = patch.corner;
      if (patch.brief !== undefined) {
        if (patch.brief) settings.view = "brief";
        else delete settings.view;
      }
      if (patch.hidden !== undefined) {
        if (patch.hidden.length > 0) settings.hidden = patch.hidden;
        else delete settings.hidden;
      }
      if (patch.auto === false) settings.rows = this.gatherLegend(frame.id);
      if (patch.auto === true) delete settings.rows;
      if (patch.repeat !== undefined) {
        if (patch.repeat) settings.repeat = true;
        else delete settings.repeat;
      }
      return { legend: settings };
    });
  }

  // --- stickers ---

  // A new sticker where the sticker tool was pressed: M size, the last
  // colour used, written by me now. Pressed on a block, it goes beside the
  // block, attached to it.
  private draftSticker(at: Point): StyledNode {
    const [width, height] = STICKER_BOXES.m;
    const on = [...this.nodes]
      .reverse()
      .find(
        (node): node is StyledNode & ShapeNode =>
          node.type !== "line" &&
          node.type !== "sticker" &&
          node.type !== "frame" &&
          hitTest(node, at, 0),
      );
    // Beside a block; on a diagram where it was pressed (still attached).
    const place =
      on && !isDiagramKind(on.type)
        ? snapPoint({ x: on.x + on.width + 64, y: on.y - 32 })
        : snapPoint({ x: at.x, y: at.y });
    const note: StickerNote = {
      color: this.stickerColor,
      size: "m",
      ...(this.me?.id && { author: { id: this.me.id, name: this.me.name } }),
      at: new Date().toISOString(),
      ...(on && { attached: on.id }),
    };
    return {
      id: "draft",
      type: "sticker",
      ...place,
      width,
      height,
      note,
      style: { ...DEFAULT_STYLE, ...stickerStyle(note) },
      text: "",
    };
  }

  // What a sticker's view needs besides the node: its footer's words and
  // the tie to its element (when that is still there).
  private stickerExtras(node: StyledNode): Partial<Pick<DrawOptions, "byline" | "tie">> {
    if (node.type !== "sticker" || !node.note) {
      return {};
    }
    const target = node.note.attached
      ? this.nodes.find((other) => other.id === node.note?.attached)
      : undefined;
    return {
      byline: noteByline(node.note, this.me?.id ?? null, Date.now()),
      tie:
        target && target.type !== "line" && target.type !== "sticker"
          ? stickerTie(nodeBounds(node), nodeBounds(target))
          : null,
    };
  }

  // Ticks or unticks the sticker task whose box is at `world`; false when
  // there is none.
  private toggleTaskAt(world: Point): boolean {
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const node = this.nodes[i] as StyledNode;
      if (node.type !== "sticker" || this.agentLocked(node.id)) continue;
      const task = this.shapes
        .get(node.id)
        ?.tasks.find(
          ({ box }) =>
            world.x >= box.x - 2 &&
            world.x <= box.x + box.width + 2 &&
            world.y >= box.y - 2 &&
            world.y <= box.y + box.height + 2,
        );
      if (!task) continue;
      const rich = (node.rich ?? richFromPlain(node.text)).map((paragraph, index) =>
        index === task.paragraph && paragraph.list === "check"
          ? paragraph.done
            ? { list: paragraph.list, runs: paragraph.runs }
            : { ...paragraph, done: true as const }
          : paragraph,
      );
      this.history?.step();
      updateNodeRich(this.doc, node.id, rich, richPlain(rich));
      return true;
    }
    return false;
  }

  // The selected stickers' note changed (colour, size, text size, author
  // and date, print, attachment). A size preset sets the box; "auto" fits
  // the height to the text.
  setStickerNote(patch: Partial<StickerNote>): void {
    const stickers = this.selectedNodes().filter((node) => node.type === "sticker");
    if (stickers.length === 0 || this.locked) {
      return;
    }
    if (patch.color) {
      this.stickerColor = patch.color;
    }
    this.history?.step(`sticker:${Object.keys(patch).join(",")}`);
    this.doc.transact(() => {
      for (const node of stickers) {
        const note: StickerNote = {
          ...((node.type === "sticker" && node.note) || parseNote(null)),
          ...patch,
        };
        // Absent flags are dropped rather than stored as false.
        for (const key of ["large", "hideMeta", "print", "attached"] as const) {
          if (!note[key]) delete note[key];
        }
        const box =
          note.size === "auto"
            ? {
                height: autoHeight(note, this.shapes.get(node.id)?.labelRect?.height ?? 0),
              }
            : patch.size
              ? {
                  width: STICKER_BOXES[note.size][0],
                  height: STICKER_BOXES[note.size][1],
                }
              : {};
        updateNode(this.doc, node.id, { note, ...box });
      }
    });
  }

  // The name of the element a sticker is attached to (null: none, or gone).
  stickerTarget(id: string): { id: string; name: string } | null {
    const sticker = this.nodes.find((node) => node.id === id);
    const target =
      sticker?.type === "sticker" && sticker.note?.attached
        ? this.nodes.find((node) => node.id === sticker.note?.attached)
        : undefined;
    return target ? { id: target.id, name: layerName(target) } : null;
  }

  // The nodes with these ids and everything inside those that are frames,
  // each once (moving them moves it all).
  // `attached`: with the stickers attached to any of them too (they move
  // and go with their element).
  private withContent(ids: readonly string[], attached = false): StyledNode[] {
    const all = new Set([...ids, ...descendants(this.tree, ids)]);
    if (attached) {
      for (const node of this.nodes) {
        const to =
          node.type === "sticker"
            ? node.note?.attached
            : node.type === "callout"
              ? node.callout?.target
              : undefined;
        if (to && all.has(to)) all.add(node.id);
      }
    }
    // A bundled link as it is without its bundle: copies and moves never take
    // the bundle's route, width or elbows into the line.
    return this.nodes.flatMap((node) =>
      all.has(node.id) ? [this.unbundled.get(node.id) ?? node] : [],
    );
  }

  // After a move: the moved nodes (the outermost of the selection; lines
  // follow their ends) go into `target`, or onto the page (null). Nodes that
  // change frame come to the front of their new siblings — together with
  // their content and their lines, keeping how those stack among themselves.
  private dropInto(target: string | null): void {
    const moved = outermost(this.tree, this.selectedIds).filter((id) => {
      const node = this.nodes.find((candidate) => candidate.id === id);
      return (
        node &&
        node.type !== "line" &&
        node.type !== "sticker" &&
        (this.tree.parent.get(id) ?? null) !== target
      );
    });
    if (moved.length === 0) {
      return;
    }
    const group = dropGroup(this.nodes, this.tree, moved, this.selectedIds);
    // Moved members of a group whose other members stay leave it.
    const leaving = chainsLeavingGroups(this.nodes, new Set(moved));
    this.doc.transact(() => {
      for (const id of moved) {
        updateNode(this.doc, id, { parent: target });
      }
      for (const [id, groups] of leaving) {
        updateNode(this.doc, id, { groups });
      }
      setOrder(
        this.doc,
        toFront(
          this.nodes.map((node) => node.id),
          group,
        ),
      );
    });
  }

  // Sets the icons of the selected shapes (lines are skipped). Icons new to a
  // shape take the user's icon style; removed ones drop their look.
  setIcons(ids: readonly string[]): void {
    const shapes = this.selectedNodes().filter((node) => node.type !== "line");
    if (shapes.length === 0 || this.locked) {
      return;
    }
    this.history?.step();
    this.doc.transact(() => {
      for (const shape of shapes) {
        this.writeIcons(shape, [...ids]);
      }
    });
    this.pushMasters();
  }

  // Appends icons to the given shapes (each keeps its own, no repeats).
  private addIcons(shapeIds: readonly string[], assetIds: readonly string[]): void {
    if (this.locked || assetIds.length === 0) {
      return;
    }
    this.history?.step();
    this.doc.transact(() => {
      for (const id of shapeIds) {
        const shape = this.nodes.find((node) => node.id === id);
        if (shape && shape.type !== "line") {
          const icons = shape.icons ?? [];
          this.writeIcons(shape, [...icons, ...assetIds.filter((asset) => !icons.includes(asset))]);
        }
      }
    });
    this.pushMasters();
  }

  private writeIcons(shape: StyledNode, icons: string[]): void {
    if (shape.type === "line") {
      return;
    }
    const before = shape.iconLooks ?? {};
    const style = this.options.iconStyle?.() ?? null;
    const looks: Record<string, IconLook> = {};
    for (const id of icons) {
      const look = before[id] ?? (!shape.icons?.includes(id) ? style : null);
      if (look && !isPlain(look)) {
        looks[id] = look;
      }
    }
    const patch = { icons: icons.slice(0, MAX_ICONS), iconLooks: looks };
    // An instance's icons are its component's (the caller pushes them).
    this.followMaster(shape, patch);
    updateNode(this.doc, shape.id, patch);
  }

  // Sets how an icon looks (null: plain) in the selected blocks or, with
  // `everywhere`, in every block of the page that shows it.
  setIconLook(assetId: string, look: IconLook | null, everywhere: boolean): void {
    if (this.locked) {
      return;
    }
    const targets = (everywhere ? this.nodes : this.selectedNodes()).filter(
      (node) => node.type !== "line" && node.icons?.includes(assetId),
    );
    if (targets.length === 0) {
      return;
    }
    this.history?.step(`icon-look:${assetId}`);
    this.doc.transact(() => {
      for (const node of targets) {
        if (node.type === "line") continue;
        const { [assetId]: _, ...rest } = node.iconLooks ?? {};
        const patch = { iconLooks: look && !isPlain(look) ? { ...rest, [assetId]: look } : rest };
        this.followMaster(node, patch);
        updateNode(this.doc, node.id, patch);
      }
    });
    this.pushMasters();
  }

  // Puts another image in an icon's place in the selected blocks (its look
  // stays).
  replaceIcon(from: string, to: string): void {
    if (this.locked || from === to) {
      return;
    }
    const targets = this.selectedNodes().filter(
      (node) => node.type !== "line" && node.icons?.includes(from),
    );
    if (targets.length === 0) {
      return;
    }
    this.history?.step();
    this.doc.transact(() => {
      for (const node of targets) {
        if (node.type === "line" || !node.icons) continue;
        const icons = node.icons.flatMap((id) => (id === to ? [] : [id === from ? to : id]));
        const { [from]: look, [to]: _, ...rest } = node.iconLooks ?? {};
        const patch = { icons, iconLooks: look ? { ...rest, [to]: look } : rest };
        this.followMaster(node, patch);
        updateNode(this.doc, node.id, patch);
      }
    });
    this.pushMasters();
  }

  // How many blocks on the page show each of these images.
  private iconUses(ids: readonly string[]): Record<string, number> {
    const uses: Record<string, number> = {};
    for (const id of ids) uses[id] = 0;
    for (const node of this.nodes) {
      if (node.type === "line") continue;
      for (const id of node.icons ?? []) {
        if (id in uses) uses[id] = (uses[id] ?? 0) + 1;
      }
    }
    return uses;
  }

  // An image dragged from the library and dropped at (clientX, clientY): added
  // to the shape there, which gets selected. False when no shape is there.
  // Changes the selected blocks' form (text, icons, links and style stay;
  // line ends move to the new outline).
  setShape(id: ShapeId): void {
    const blocks = this.selectedNodes().filter(
      (node) =>
        node.type === "rect" ||
        node.type === "ellipse" ||
        node.type === "triangle" ||
        node.type === "shape",
    );
    if (blocks.length === 0 || this.locked) {
      return;
    }
    this.history?.step();
    const basic = id === "rect" || id === "ellipse" || id === "triangle";
    this.doc.transact(() => {
      for (const node of blocks) {
        const patch = { type: basic ? id : "shape", kind: basic ? null : id };
        this.followMaster(node, patch);
        writeNodeFields(this.doc, node.id, patch);
      }
    });
    this.pushMasters();
    if (!basic) {
      this.shapeKind = id;
    }
  }

  // A block from the «+ Вставить» palette: its form `kind`, a built-in
  // style `preset` (a flowchart's step comes in its kind's tone), `name` as
  // its label and library `icons`, where `insertPlace` finds room (the frame
  // grows if needed) or
  // centred where it was dropped, selected and brought into view. `edit`:
  // its label is typed straight away, the words selected («all», to type
  // over them) or the caret after them («end»); it is a block just made, so
  // that is the smart block's (smart-block.ts). Its id; null when the page
  // takes no edits.
  insertBlock(block: {
    kind: ShapeId;
    name: string;
    preset?: string;
    icons?: readonly string[];
    drop?: Point;
    edit?: "all" | "end";
  }): string | null {
    if (!this.ready || this.locked || this.diagramEditing) {
      return null;
    }
    const { kind, icons = [] } = block;
    const basic = kind === "rect" || kind === "ellipse" || kind === "triangle";
    const flow = !basic && isFlowKind(kind) ? kind : null;
    const [width, height] = flow ? FLOW_INFO[flow].size : shapeInfo(kind).size;
    const { at, frame } = this.placeNew({ width, height }, block.drop);
    // Dropped on a container (or a frame): into it.
    const parent = block.drop
      ? holderAt(this.nodes, this.tree, block.drop, this.agentLocks)
      : (frame?.id ?? null);
    const iconStyle = this.options.iconStyle?.();
    this.finishEditing();
    this.history?.step();
    const id = crypto.randomUUID();
    this.doc.transact(() => {
      addNode(
        this.doc,
        {
          ...(basic ? { type: kind } : { type: "shape" as const, kind }),
          ...at,
          width,
          height,
          ...(parent && { parent }),
          ...(icons.length > 0 && { icons: [...icons] }),
          ...(icons.length > 0 &&
            iconStyle &&
            !isPlain(iconStyle) && {
              iconLooks: Object.fromEntries(icons.map((icon) => [icon, iconStyle])),
            }),
          style: { ...this.options.defaultStyle, ...this.catalogStyle(kind, block.preset) },
          text: block.name,
        },
        id,
      );
      if (frame && parent === frame.id) {
        this.growFrame({ ...frame, id, ...at, parent: frame.id }, { width, height });
      }
    });
    if (!basic) {
      this.shapeKind = kind;
    }
    this.tool = "select";
    this.context = [];
    this.selectedIds = [id];
    this.fresh = id;
    this.reveal([id]);
    if (block.edit) {
      this.startEditing(id, block.edit === "all");
    } else {
      this.render();
      this.emit();
    }
    return id;
  }

  // The style a catalog block brings: a flowchart step's tone, else its
  // built-in preset's colours (nothing for the user's own style).
  private catalogStyle(kind: ShapeId, preset?: string): Partial<NodeStyle> {
    if (kind !== "rect" && kind !== "ellipse" && kind !== "triangle" && isFlowKind(kind)) {
      return flowStyle(kind);
    }
    return BUILT_IN_PRESETS.find((candidate) => candidate.id === preset)?.style ?? {};
  }

  // Imported nodes (a diagram, `width` × `height` from their top-left
  // corner) put on this page: to the right of what is there (or in the
  // middle of the view on an empty page), selected and brought into view.
  // False when the page takes no edits now (not mounted yet, read-only, not
  // synced): nothing was put on it.
  insertImported(
    items: readonly { id: string; node: NewNode }[],
    width: number,
    height: number,
  ): boolean {
    if (!this.ready || this.locked) {
      return false;
    }
    if (items.length === 0) {
      return true;
    }
    const tops = this.nodes.filter(
      (node) => !this.tree.parent.has(node.id) && node.type !== "line",
    );
    const content = unionBounds(tops.map(nodeBounds));
    let at: Point;
    if (content) {
      at = snapPoint({ x: content.x + content.width + 128, y: content.y });
    } else {
      const view = this.visibleWorld();
      at = snapPoint({
        x: view.x + (view.width - width) / 2,
        y: view.y + (view.height - height) / 2,
      });
    }
    const placed = offsetNodes(items, at.x, at.y);
    this.history?.step();
    this.doc.transact(() => {
      for (const { id, node } of placed) addNode(this.doc, node, id);
    });
    const ids = new Set(placed.map((item) => item.id));
    this.tool = "select";
    this.context = [];
    this.selectedIds = placed
      .filter(({ node }) => node.type === "line" || !node.parent || !ids.has(node.parent))
      .filter(({ node }) => node.type !== "line")
      .map((item) => item.id);
    this.reveal(this.selectedIds, true);
    this.render();
    this.emit();
    return true;
  }

  // Text put on the page as a text element (text-element.ts): in the middle
  // of the view («Как текст» for pasted code), or from `at` (world px;
  // pasted words), in the frame there when it lies in it whole. `code`: in
  // the mono font. Short lines keep their width (auto width), long ones wrap
  // at 640 px; its height follows its words once it is drawn (fitText).
  insertText(text: string, { at, code = true }: { at?: Point | null; code?: boolean } = {}): void {
    if (!this.ready || this.locked) {
      return;
    }
    const lines = text.slice(0, MAX_TEXT_LENGTH).split("\n");
    const longest = Math.max(...lines.map((line) => line.length));
    const auto = longest <= PASTE_AUTO_WIDTH;
    const width = Math.min(640, Math.max(GRID * 2, Math.ceil(longest * 7.6)));
    // Long lines wrap.
    const rows = lines.reduce(
      (sum, line) => sum + Math.max(1, Math.ceil((line.length * 7.6) / width)),
      0,
    );
    const height = Math.max(18, Math.ceil(rows * 18));
    const view = this.visibleWorld();
    const corner = snapPoint(
      at ?? { x: view.x + (view.width - width) / 2, y: view.y + (view.height - height) / 2 },
    );
    const holder = at ? holderAt(this.nodes, this.tree, at, this.agentLocks) : null;
    const frame = holder ? this.nodes.find((node) => node.id === holder) : undefined;
    const box = frame && nodeBounds(frame);
    const inside =
      !!box &&
      corner.x >= box.x &&
      corner.y >= box.y &&
      corner.x + width <= box.x + box.width &&
      corner.y + height <= box.y + box.height;
    this.history?.step();
    const id = addNode(this.doc, {
      type: "text",
      ...corner,
      width,
      height,
      ...(auto && { autoWidth: true as const }),
      ...(inside && holder && { parent: holder }),
      text,
      style: {
        ...this.options.defaultStyle,
        ...TEXT_DEFAULTS,
        ...TEXT_LOOK,
        ...(code && { fontFamily: "mono" as const }),
      },
    });
    this.tool = "select";
    this.selectedIds = [id];
    this.render();
    this.emit();
  }

  // The world point under client coordinates (a drop on the canvas).
  worldAt(clientX: number, clientY: number): Point {
    const rect = this.app.canvas.getBoundingClientRect();
    return screenToWorld(this.camera, { x: clientX - rect.left, y: clientY - rect.top });
  }

  screenToWorld(screen: Point): Point {
    return screenToWorld(this.camera, screen);
  }

  dropIcon(clientX: number, clientY: number, assetId: string): boolean {
    if (!this.ready || this.locked) {
      return false;
    }
    const rect = this.app.canvas.getBoundingClientRect();
    const node = this.nodeAt({ x: clientX - rect.left, y: clientY - rect.top });
    if (!node || node.type === "line") {
      return false;
    }
    this.addIcons([node.id], [assetId]);
    this.selectedIds = [node.id];
    this.tool = "select";
    this.render();
    this.emit();
    return true;
  }

  selectAll(): void {
    // Inside a diagram there is nothing else to select.
    if (this.locked || this.diagramEditing) {
      return;
    }
    this.tool = "select";
    // Inside entered groups: everything in the innermost one.
    this.selectedIds = this.nodes
      .filter((node) => inContext(chainOf(node), this.context))
      .map((node) => node.id);
    this.render();
    this.emit();
  }

  // --- document sync & rendering ---

  // After every change of the page: the scene derived again from what the
  // document holds. Read-only: what is shown (references' blocks,
  // participants' names) is derived here, never written back.
  private readonly sync = (): void => {
    this.componentsChanged = false;
    const scene = deriveScene(this.reader.read(), this.crossings, this.components);
    this.nodes = scene.nodes;
    this.byId = scene.byId;
    this.tree = scene.tree;
    this.bundles = scene.bundles;
    this.unbundled = scene.unbundled;
    this.gaps = scene.gaps;
    this.containers = containerScene(this.nodes, this.tree);
    this.updateAgentLocks();
    // Drop nodes deleted by someone else.
    const alive = new Set(this.nodes.map((node) => node.id));
    if (this.selectedIds.some((id) => !alive.has(id))) {
      this.selectedIds = this.selectedIds.filter((id) => alive.has(id));
    }
    // Entered groups that are gone (ungrouped, deleted elsewhere).
    const depth = this.context.findIndex((id) => groupMembers(this.nodes, id).length === 0);
    if (depth !== -1) {
      this.context = this.context.slice(0, depth);
    }
    if (this.editingId && !this.nodes.some((node) => node.id === this.editingId)) {
      this.finishEditing();
    }
    this.render();
    this.emit(); // the selected node's style may have changed remotely
  };

  private groupState(): Pick<Selection, "group" | "units" | "hasGroups"> {
    const units = selectedUnits(this.nodes, this.selectedIds, this.context);
    const id = selectedGroup(this.nodes, this.selectedIds, this.context);
    return {
      units: units.length,
      hasGroups: units.some((unit) => unit.group),
      group: id
        ? {
            id,
            name: groupName(this.nodes, id),
            count: selectedUnits(this.nodes, this.selectedIds, [...this.context, id]).length,
          }
        : null,
    };
  }

  // Notifies React only when something it shows changed (sync runs on every
  // remote keystroke and drag step).
  private emit(): void {
    this.keepDiagramEdit();
    if (
      this.awareness &&
      this.me &&
      this.awareness.getStates().get(this.awareness.clientID)?.editingDiagram !==
        this.diagramEditing
    ) {
      this.awareness.setLocalStateField("editingDiagram", this.diagramEditing);
    }
    // A block stays «just made» while it is the only selection.
    if (this.fresh && (this.selectedIds.length !== 1 || this.selectedIds[0] !== this.fresh)) {
      this.fresh = null;
    }
    const smart = this.smart && this.smartList().length > 0 ? this.smart : null;
    const nodes = this.selectedNodes();
    const top = nodes.at(-1);
    const types = new Set(nodes.map((node) => node.type));
    const state: EditorState = {
      tool: this.tool,
      shapeKind: this.shapeKind,
      sheetHover: this.sheetHover,
      newContainer: this.newContainerState(),
      diagram: this.diagramState(),
      mindEdit: this.mindEditState(),
      seqEdit: this.seqEditState(),
      agentFrames: this.marks.labelled(this.byId),
      deleteUsed: this.deleteUsed && {
        names: this.deleteUsed.names,
        referrers: this.deleteUsed.referrers.map((referrer) => {
          const line = this.byId.get(referrer.id)?.type === "line";
          return {
            id: referrer.id,
            kind: referrer.kind,
            frame: referrer.frame,
            what: referrerWhat(referrer, line),
            label: referrerLabel(referrer, line),
            messages: participantMessages(this.nodes, referrer),
          };
        }),
        refs: this.deleteUsed.referrers.filter((referrer) => referrer.kind !== "sheet").length,
      },
      selection: top
        ? {
            ids: nodes.map((node) => node.id),
            diagram:
              nodes.length === 1 &&
              (top.type === "sequence" || top.type === "mindmap" || top.type === "datamodel")
                ? {
                    kind: top.type,
                    frame: this.holderName(top.id),
                    editing: this.diagramEditing === top.id,
                  }
                : null,
            types: [...types],
            kinds: nodes.map((node) => node.type),
            shapes: this.layoutUnits().length,
            style: top.style,
            mixed: mixedStyleKeys(nodes.map((node) => node.style)),
            icons: top.type === "line" ? [] : (top.icons ?? []),
            iconLooks: top.type === "line" ? {} : (top.iconLooks ?? {}),
            iconUses: top.type === "line" ? {} : this.iconUses(top.icons ?? []),
            clip: top.type === "frame" && top.clip !== false,
            text: top.text.trim().split("\n")[0] ?? "",
            // Orthogonal routes are computed: hand edits live in channels;
            // straight lines keep hand bends as points.
            topLevel: !this.tree.parent.has(top.id),
            ...this.groupState(),
            form:
              top.type === "shape"
                ? (top.kind ?? "process")
                : top.type === "rect" || top.type === "ellipse" || top.type === "triangle"
                  ? top.type
                  : null,
            note: top.type === "sticker" ? (top.note ?? null) : null,
            sheet: top.type === "frame" ? this.sheetState(top) : null,
            port: this.selectedPortInfo(),
            meta:
              top.type === "rect" ||
              top.type === "ellipse" ||
              top.type === "triangle" ||
              top.type === "shape"
                ? { replicas: top.replicas ?? null, badges: top.badges ?? null }
                : null,
            canAddSteps:
              top.type === "frame" &&
              this.nodes.some(
                (node) => node.step && ancestors(this.tree, node.id).includes(top.id),
              ) &&
              !this.nodes.some(
                (node) => node.type === "steps" && this.tree.parent.get(node.id) === top.id,
              ),
            step:
              top.type === "line" || this.plusBlock(top.id)
                ? { value: top.step ?? null, next: nextStep(this.stepsAround(top)) }
                : null,
            sheetLink:
              top.type === "line" || this.plusBlock(top.id)
                ? { value: top.link ?? null, sheets: this.sheets() }
                : null,
            callout:
              top.type === "callout"
                ? {
                    settings: top.callout ?? parseCallout(null),
                    target: this.calloutTarget(top),
                  }
                : null,
            stepRows:
              top.type === "steps"
                ? stepRows(top.steps ?? {}, frameSteps(top, this.nodes, this.tree))
                : null,
            container: top.type === "container" ? this.containerState(top) : null,
            sequence: top.type === "sequence" ? this.sequenceInfo(top) : null,
            mindmap: top.type === "mindmap" ? this.mindInfo(top) : null,
            er:
              top.type === "datamodel"
                ? {
                    settings: top.er ?? parseEr(null),
                    picked: this.diagramEditing === top.id ? this.selectedEr : null,
                    edit: this.diagramEditing === top.id ? this.erEdit : null,
                    link: this.diagramEditing === top.id ? this.erLink : null,
                  }
                : null,
            bundle: this.bundleInfo(),
            canAddZone:
              top.type === "frame" || this.selectedNodes().every((node) => this.plusBlock(node.id)),
            canWrap: wrapPlan(this.nodes, this.tree, this.selectedIds) !== null,
            attachedTo: top.type === "sticker" ? this.stickerTarget(top.id) : null,
            ref:
              top.type !== "line" && top.ref
                ? (() => {
                    const block = this.nodes.find((node) => node.id === top.ref);
                    return block && block.type !== "line" && !block.ref
                      ? { id: block.id, name: layerName(block) }
                      : null;
                  })()
                : null,
            isRef: top.type !== "line" && !!top.ref,
            component: this.componentInfo(top),
            canSaveComponent: nodes.length === 1 && canSaveAsComponent(top) && !this.locked,
            canRefer: nodes.some((node) => canRefer(node) && !(node.type !== "line" && node.ref)),
            bent:
              top.type === "line" &&
              (top.style.routing === "orthogonal"
                ? Object.keys(top.channels ?? {}).length > 0
                : (top.points?.length ?? 0) > 0),
          }
        : null,
      zoom: this.camera.zoom,
      editing: this.editingId
        ? {
            id: this.editingId,
            rich: this.textarea instanceof HTMLDivElement,
            sticker: this.editingSticker(),
            smart: smart && { text: smart.text, active: smart.active },
          }
        : null,
      canUndo: !this.locked && (this.history?.canUndo ?? false),
      canRedo: !this.locked && (this.history?.canRedo ?? false),
      // In reading order, as the outline and the export list them.
      frames: readingOrder(this.sheetFrames(), nodeBounds).map((frame) => ({
        id: frame.id,
        name: layerName(frame),
        format: frame.format ?? "custom",
        orientation: frameOrientation(frame),
      })),
    };
    const key = JSON.stringify(state);
    if (key !== this.lastEmitted) {
      this.lastEmitted = key;
      this.options.onChange(state);
    }
  }

  private readonly image = (id: string, color?: string) => this.images?.get(id, color) ?? null;

  // What a line's label sits on: the fill of the innermost frame it is in
  // that has one, else `page` (the canvas; white paper in exports).
  // `hidden`: a frame left out of the picture (its fill does not count).
  // `look`: the frames as drawn (on the dark desk: `drawn`).
  private surfaceOf(
    node: StyledNode,
    dark: boolean,
    page: number,
    hidden?: string,
    look: (frame: StyledNode) => StyledNode = (frame) => frame,
  ): number {
    for (const id of ancestors(this.tree, node.id)) {
      const found = id === hidden ? undefined : this.nodes.find((candidate) => candidate.id === id);
      const frame = found && look(found);
      if (frame && (frame.style.fillStyle === "solid" || frame.style.fillStyle === "gradient")) {
        return resolveColor(frame.style.fillColor, dark);
      }
    }
    return page;
  }

  // Which nodes the dark desk draws in dark colours and its sheets
  // (desk.ts), made again when the page changes; none on the light desk.
  private deskMemo: { nodes: readonly StyledNode[]; tree: FrameTree; layout: DeskLayout } | null =
    null;
  private get deskLayout(): DeskLayout {
    if (!this.surface.dark) return NO_DESK;
    const memo = this.deskMemo;
    if (memo?.nodes === this.nodes && memo.tree === this.tree) return memo.layout;
    const layout = deskLayout(this.nodes, this.tree);
    this.deskMemo = { nodes: this.nodes, tree: this.tree, layout };
    return layout;
  }

  // A node as the canvas draws it: in dark colours on the dark desk, a sheet
  // on it on light paper, else as stored (print colours).
  private drawn(node: StyledNode): StyledNode {
    const { desk, sheets } = this.deskLayout;
    if (desk.has(node.id)) return deskNode(node);
    return sheets.has(node.id) ? deskSheet(node, this.surface.sheet) : node;
  }
  private readonly drawnFrame = (node: StyledNode) => this.drawn(node);

  // Whether the node being edited lies on the dark desk outside any sheet
  // (drawn in dark colours): the editing hint under it takes the desk's
  // tokens, else the paper's.
  editingOnDarkDesk(): boolean {
    return this.editingId !== null && this.deskLayout.desk.has(this.editingId);
  }

  // Label sharpness for the zoom, settled: while the zoom keeps changing the
  // labels keep the last one (scaled, briefly soft) instead of every label
  // being redrawn on every wheel step; 150ms after it stops they catch up.
  private textRes = 0;
  private textResTimer: ReturnType<typeof setTimeout> | null = null;
  private settledTextResolution(): number {
    const wanted = textResolution(this.camera.zoom, window.devicePixelRatio || 1);
    if (this.textRes === 0) {
      this.textRes = wanted;
    }
    if (wanted !== this.textRes) {
      if (this.textResTimer) {
        clearTimeout(this.textResTimer);
      }
      this.textResTimer = setTimeout(() => {
        this.textResTimer = null;
        this.textRes = textResolution(this.camera.zoom, window.devicePixelRatio || 1);
        if (!this.destroyed) {
          this.render();
        }
      }, 150);
    }
    return this.textRes;
  }

  private render(): void {
    if (!this.ready) {
      return;
    }
    this.keepDiagramEdit();
    // Sheets keep their print colours in the dark theme (no inversion); what
    // lies on the dark desk outside them is mapped to dark colours before it
    // is drawn (`drawn`, desk.ts), so views always draw the colours given.
    const dark = false;
    const resolution = this.settledTextResolution();
    this.world.position.set(this.camera.x, this.camera.y);
    this.world.scale.set(this.camera.zoom);
    this.scheduleCameraReport();
    this.paintBackground();
    this.renderCursors();

    // Only what can show on screen (plus a margin) is drawn and kept up to
    // date; the rest is hidden and catches up when it comes into view. A
    // view is made the first time its node shows, and dropped some time
    // after it went off screen when there are many (`evictViews`).
    const onScreen = viewBox(this.camera, this.app.screen.width, this.app.screen.height, 256);
    const now = performance.now();
    const alive = new Set<string>();
    const footnotes = this.footnoteLetters();
    const sheets = this.sheets();
    const sheetOf = (link: { frame: string } | undefined) => {
      if (!link) return undefined;
      const sheet = sheets.find((ref) => ref.frameId === link.frame);
      return { label: sheet ? sheetLabel(sheet) : "", broken: !sheet };
    };
    const { marks: locks, draws: containerDraws } = this.containers;
    // Ports with a line on them (drawn filled), their numbers on the lines.
    const { used: usedPorts, tags: portTags } = this.portDecor(this.nodes);
    for (const node of this.nodes) {
      alive.add(node.id);
      let view = this.shapes.get(node.id);
      // A block draws its bus's trunk too: on screen while that is.
      const bus = this.bundles.bundles.get(node.id);
      if (
        !overlaps(drawExtent(node), onScreen) &&
        !((bus?.bus || bus?.label?.text) && overlaps(bus.extent, onScreen))
      ) {
        if (view?.root.visible) {
          view.root.visible = false;
          // A sheet's stamp and legend go with it.
          view.overlay.visible = false;
          this.hiddenViews.set(node.id, now);
        }
        continue;
      }
      if (!view) {
        view = new NodeView();
        this.shapes.set(node.id, view);
      } else if (!view.root.visible) {
        view.root.visible = true;
        view.overlay.visible = true;
        this.hiddenViews.delete(node.id);
      }
      // A data model as drawn while a table of it is dragged.
      view.draw(node.type === "datamodel" ? this.erShown(node) : this.drawn(node), dark, {
        container: containerDraws.get(node.id),
        textResolution: resolution,
        hideLabel: node.id === this.editingId,
        gaps: this.gaps.get(node.id),
        image: this.image,
        surface:
          node.type === "line"
            ? this.surfaceOf(node, dark, this.surface.canvas, undefined, this.drawnFrame)
            : undefined,
        ...(node.type === "sticker" && this.stickerExtras(node)),
        ...(node.type !== "line" &&
          node.ports?.length && {
            ports: {
              used: usedPorts.get(node.id) ?? [],
              selected: this.selectedPort?.nodeId === node.id ? this.selectedPort.portId : null,
            },
          }),
        sheet: this.sheetDraw(node, true),
        ...(portTags.has(node.id) && { portTags: portTags.get(node.id) }),
        ...(node.type === "steps" && {
          steps: stepRows(node.steps ?? {}, frameSteps(node, this.nodes, this.tree)),
        }),
        ...(node.type === "callout" && {
          callout: {
            leader: this.leaderOf(node),
            letter: footnotes.byCallout.get(node.id) ?? null,
          },
        }),
        ...(footnotes.byBlock.has(node.id) && { footnotes: footnotes.byBlock.get(node.id) }),
        ...(node.link && { sheetLink: sheetOf(node.link) }),
        ...(locks.has(node.id) && { locks: locks.get(node.id) }),
        ...(this.bundles.casing.has(node.id) && { casing: true }),
        ...this.busDraw(
          this.bundles.bundles.get(node.id),
          this.gaps,
          this.bundleSurface(this.bundles.bundles.get(node.id), dark, this.surface.canvas),
        ),
        ...(node.type === "datamodel" && {
          er: this.diagramEditing === node.id ? this.selectedEr : null,
        }),
        // A diagram lying on the dark desk outside a sheet (desk.ts).
        ...(this.deskLayout.diagrams.has(node.id) && { onDesk: true }),
        ...(node.type === "mindmap" && {
          mindmap: {
            selection:
              this.selectedMind?.nodeId === node.id && this.diagramEditing === node.id
                ? this.selectedMind.item
                : null,
            editing: this.mindEditing?.nodeId === node.id ? this.mindEditing.item : null,
            links: this.mindLinks(node),
            // The picked node's «+» (child, sibling) where it can be edited.
            plus: !this.locked && !this.agentLocked(node.id),
          },
        }),
        ...(node.type === "sequence" && {
          sequence: {
            names: this.seqNames(node),
            participants: node.type === "sequence" ? this.namedSequence(node).participants : [],
            selection: this.seqSelection(node),
          },
        }),
      });
      // Sized to their content after my changes only (`fitDue`).
      if (this.fitDue.delete(node.id)) {
        if (node.type === "callout") this.fitCallout(node, view);
        if (node.type === "text") this.fitText(node);
        if (node.type === "sequence") this.fitSequence(node);
        if (node.type === "mindmap") this.fitMindmap(node);
        if (node.type === "datamodel") this.fitEr(node);
        if (node.type === "steps") this.fitStepList(node, view);
      }
    }
    for (const id of this.fitDue) if (!alive.has(id)) this.fitDue.delete(id);
    placeViews(this.nodes, this.tree, this.shapes, this.shapeLayer, this.frameGroups);
    for (const [id, view] of this.shapes) {
      if (!alive.has(id)) {
        view.destroy();
        this.shapes.delete(id);
        this.hiddenViews.delete(id);
      }
    }
    this.scheduleEviction();
    this.renderFrameLabels();

    if (this.agentLocks.size > 0 && this.selectedIds.some((id) => this.agentLocked(id))) {
      this.selectedIds = this.selectedIds.filter((id) => !this.agentLocked(id));
    }
    this.renderPreview();
    this.renderSelection();
    this.renderAgentMarks();
    this.positionTextarea();
    this.requestFrame();
  }

  // Once more views are off screen than are kept, the ones off screen
  // longest go while the browser is idle (`delay`: not before then).
  private scheduleEviction(delay = 0): void {
    if (this.evictRequest || this.destroyed || this.hiddenViews.size <= KEPT_VIEWS) {
      return;
    }
    if (delay > 0) {
      const timer = window.setTimeout(() => {
        this.evictRequest = null;
        this.scheduleEviction();
      }, delay);
      this.evictRequest = { cancel: () => window.clearTimeout(timer) };
      return;
    }
    this.evictRequest = whenIdle((deadline) => {
      this.evictRequest = null;
      this.evictViews(deadline);
    });
  }

  // Drops views off screen for VIEW_TTL beyond the KEPT_VIEWS most recently
  // hidden, a batch at a time while there is idle time; never one in use
  // (selected, edited, hovered), nor under a gesture (the next render looks
  // again). They are made again when their nodes show.
  private evictViews(deadline: { timeRemaining(): number }): void {
    if (this.destroyed || this.interaction.kind !== "idle") return;
    const inUse = new Set(this.selectedIds);
    for (const id of [this.editingId, this.hoverId, this.mindEditing?.nodeId]) {
      if (id) inUse.add(id);
    }
    for (;;) {
      const { drop, wait } = staleViews(this.hiddenViews, performance.now(), {
        keep: KEPT_VIEWS,
        minAge: VIEW_TTL,
        limit: EVICT_BATCH,
        inUse,
      });
      for (const id of drop) {
        this.shapes.get(id)?.destroy();
        this.shapes.delete(id);
        this.hiddenViews.delete(id);
      }
      if (drop.length < EVICT_BATCH) {
        if (wait !== null) this.scheduleEviction(wait);
        return;
      }
      if (deadline.timeRemaining() < 2) {
        this.scheduleEviction();
        return;
      }
    }
  }

  // --- clipboard ---

  // Clipboard shortcuts belong to the canvas only when nothing else (a text
  // field, a dialog or menu) has the focus.
  private ownsClipboard(): boolean {
    return this.ready && !this.destroyed && !isTypingTarget(document.activeElement);
  }

  private readonly onCopy = (event: ClipboardEvent): void => {
    // A frame is copied with its content.
    const nodes = this.withContent(this.selectedIds);
    if (nodes.length === 0 || !event.clipboardData || !this.ownsClipboard()) {
      return;
    }
    event.preventDefault();
    // Participants as shown (their blocks' names and icons): pasted where
    // those blocks are not, they keep them.
    const data = serializeNodes(
      nodes.map((node) =>
        node.type === "sequence" ? { ...node, sequence: this.namedSequence(node) } : node,
      ),
    );
    event.clipboardData.setData(CLIPBOARD_TYPE, data);
    event.clipboardData.setData("text/plain", clipboardText(nodes));
    this.lastPaste = data;
    this.pasteStep = 0;
  };

  private readonly onCut = (event: ClipboardEvent): void => {
    // Inside a diagram a cut would take the whole diagram away.
    if (this.diagramEditing) return;
    this.onCopy(event);
    if (event.defaultPrevented) {
      this.deleteSelection();
    }
  };

  private readonly onPaste = (event: ClipboardEvent): void => {
    // Mermaid while a sequence is edited replaces its scenario.
    if (this.pasteIntoSequence(event)) return;
    // Pasted image files become icons of the selected shapes.
    const images = [...(event.clipboardData?.files ?? [])].filter((file) =>
      ["image/png", "image/svg+xml"].includes(file.type),
    );
    const shapes = this.selectedNodes().filter((node) => node.type !== "line");
    if (
      images.length > 0 &&
      shapes.length > 0 &&
      this.options.uploadImages &&
      !this.locked &&
      this.ownsClipboard()
    ) {
      event.preventDefault();
      const ids = shapes.map((shape) => shape.id);
      void this.options.uploadImages(images).then((assets) => this.addIcons(ids, assets));
      return;
    }
    const data = event.clipboardData?.getData(CLIPBOARD_TYPE);
    if (!data && !this.locked && this.ownsClipboard()) {
      const text = event.clipboardData?.getData("text/plain") ?? "";
      const pasted = text.trim() ? readPaste(text, this.nodes) : null;
      if (pasted?.kind === "blocks" && this.options.onDiagramPaste) {
        event.preventDefault();
        this.options.onDiagramPaste(text, pasted.format);
        return;
      }
      // Outside a diagram's edit mode: a diagram object, tables or the words.
      if (pasted && pasted.kind !== "blocks" && !this.diagramEditing) {
        event.preventDefault();
        this.pasteText(text, pasted);
        return;
      }
    }
    if (!data || this.locked || !this.ownsClipboard()) {
      return;
    }
    event.preventDefault();
    // Copied in a newer scribble: not pasted (an older copy is converted).
    const { nodes, newer } = readClipboard(data);
    if (newer) {
      this.options.onNotice?.(NEWER_CLIPBOARD);
      return;
    }
    this.pasteStep = data === this.lastPaste ? this.pasteStep + 1 : 1;
    this.lastPaste = data;
    this.addCopies(placeCopies(nodes, this.visibleWorld(), this.pasteStep));
  };

  // Pasted text that is not block-diagram code (paste.ts): a sequence or a
  // mind map object, or tables, in the frame under the pointer (else on the
  // page) where there is room; anything else — diagram code that does not
  // read too, with a notice of its line — as a text block at the pointer.
  // Selected; one undo step.
  private pasteText(text: string, pasted: Exclude<Pasted, { kind: "blocks" }>): void {
    const pointer =
      this.pointerInside && this.lastPointer ? screenToWorld(this.camera, this.lastPointer) : null;
    if (pasted.kind === "datamodel" && pasted.notice) this.options.onNotice?.(pasted.notice);
    if (pasted.kind === "text") {
      if (pasted.failed !== null) {
        this.options.onNotice?.(`Не удалось разобрать, строка ${pasted.failed}`);
      }
      this.insertText(text, { at: pointer, code: pasted.failed !== null });
      return;
    }
    const origin = { x: 0, y: 0 };
    let items: { id: string; node: NewNode }[];
    let size: { width: number; height: number };
    const laid =
      pasted.kind === "sequence"
        ? layoutSequence(pasted.sequence, origin)
        : pasted.kind === "datamodel"
          ? layoutEr(pasted.er, origin)
          : layoutMindmap(pasted.mindmap, origin);
    size = { width: laid.width, height: laid.height };
    items = [
      {
        id: crypto.randomUUID(),
        node: {
          type: pasted.kind,
          ...origin,
          ...size,
          ...(pasted.kind === "sequence"
            ? { sequence: pasted.sequence }
            : pasted.kind === "datamodel"
              ? { er: pasted.er }
              : { mindmap: pasted.mindmap }),
          text: DIAGRAM_INFO[pasted.kind].name,
        },
      },
    ];
    const view = this.visibleWorld();
    const point = pointer ?? { x: view.x + view.width / 2, y: view.y + view.height / 2 };
    const holder = frameAt(this.nodes, this.tree, point, this.agentLocks);
    const found = holder ? this.nodes.find((node) => node.id === holder) : undefined;
    const frame = found?.type === "frame" ? found : null;
    const at = pasteSpot(size, point, this.levelBoxes(holder), frame && sheetArea(frame));
    this.history?.step();
    this.doc.transact(() => {
      for (const { id, node } of offsetNodes(items, at.x, at.y)) {
        addNode(this.doc, frame && node.type !== "line" ? { ...node, parent: frame.id } : node, id);
      }
      // As one box in the frame (an id the frame tree doesn't know).
      if (frame) this.growFrame({ ...frame, id: "", x: at.x, y: at.y, parent: frame.id }, size);
    });
    this.tool = "select";
    this.context = [];
    this.selectedIds = items.map((item) => item.id);
    this.reveal(this.selectedIds);
    this.render();
    this.emit();
  }

  private addCopies(copies: Copy[]): void {
    if (copies.length === 0) {
      return;
    }
    const ids: string[] = [];
    this.history?.step();
    // Groups copied whole become new groups; copies of part of a group on
    // this page join it.
    const sources = new Set(copies.map((copy) => copy.sourceId));
    const chains = remapCopiedGroups(
      copies.map((copy) => copy.groups ?? []),
      (id) => groupMembers(this.nodes, id).every((member) => sources.has(member.id)),
      (id) => groupMembers(this.nodes, id).length > 0,
      () => crypto.randomUUID(),
    );
    // References keep only blocks of this page (copied from another, they
    // keep what they showed).
    const onPage = new Set(this.nodes.map((node) => node.id));
    const assigned = assignCopyIds(
      copies.map((copy, i) => ({ ...copy, groups: chains[i] ?? [] })),
      undefined,
      (id) => onPage.has(id),
    );
    const fresh = new Set(assigned.map(({ id }) => id));
    const placementNodes: StyledNode[] = [
      ...this.nodes,
      ...assigned.map(({ id, node }) => ({
        ...node,
        id,
        text: node.text ?? "",
        style: { ...DEFAULT_STYLE, ...node.style },
      })),
    ];
    const placementTree = frameTree(placementNodes);
    const placementIds = nodeLookup(placementNodes);
    this.doc.transact(() => {
      for (const { id, node } of assigned) {
        // A copy stays in its original's holder while its centre lands in
        // it, else goes to the nearest holder round that one holding it.
        const placed =
          node.type !== "line" && node.parent && !fresh.has(node.parent)
            ? {
                ...node,
                parent: copyHolder(placementIds, placementTree, node.parent, centerOf(node), id),
              }
            : node;
        ids.push(addNode(this.doc, placed, id));
      }
    });
    this.selectedIds = ids;
    this.tool = "select";
    this.render();
    this.emit();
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

  // Outline activation explicitly targets its row. Other HTML controls keep
  // native Enter handling without sending their key into the canvas.
  editNode(id: string): void {
    if (this.locked) return;
    const node = this.nodes.find((candidate) => candidate.id === id);
    if (!node) return;
    if (isDiagramKind(node.type)) this.enterDiagram(id);
    else this.startEditing(id);
  }

  // `selectAll`: the words selected, to type over them (else the caret goes
  // after them).
  private startEditing(id: string, selectAll = false): void {
    const node = this.nodes.find((candidate) => candidate.id === id);
    // A legend has no words of its own: it lists the frame's.
    if (
      !node ||
      this.locked ||
      node.type === "steps" ||
      node.type === "container" ||
      node.type === "sequence" ||
      node.type === "mindmap" ||
      node.type === "datamodel"
    ) {
      return;
    }
    // A reference's words are its block's: edit them there.
    if (node.type !== "line" && node.ref && this.nodes.some((other) => other.id === node.ref)) {
      this.startEditing(node.ref);
      return;
    }
    // A block just made: its name typed now lists the catalog blocks it may
    // stand for (smart-block.ts); editing it later does not.
    const fresh = this.fresh === id && node.type !== "line" && node.type !== "sticker";
    this.fresh = null;
    this.finishEditing();
    this.cancelInteraction();
    this.selectedIds = [id];
    this.editingId = id;
    // The whole editing session is one step (a new text's words join the
    // step that put it in).
    if (this.newText !== id) {
      this.newText = null;
      this.history?.step();
    }
    if (
      node.type === "rect" ||
      node.type === "ellipse" ||
      node.type === "triangle" ||
      node.type === "shape" ||
      node.type === "sticker" ||
      node.type === "text"
    ) {
      this.smart = fresh ? { id, text: node.text, active: 0, typed: false, done: false } : null;
      this.startRichEditing(node, selectAll);
      return;
    }
    // A frame's name is one line: Enter finishes it, pasted line breaks
    // become spaces. A bundled link's words sit on its short last run:
    // Enter finishes them too (Shift+Enter breaks the line).
    this.openTextField(
      node.text,
      node.type === "frame" ? "one-line" : this.bundles.owners.has(id) ? "enter" : "multi",
      (text) => updateNodeText(this.doc, id, text),
    );
  }

  // The field a line's label, a frame's name or a bundle's words are typed
  // in (positionTextarea puts it over them): written on every input
  // (`write`); Esc or ⌘/Ctrl+Enter leaves; plain Enter leaves too unless
  // `lines` is "multi" (a new line), and a "one-line" field turns line breaks
  // into spaces.
  private openTextField(
    value: string,
    lines: "multi" | "enter" | "one-line",
    write: (text: string) => void,
    label = "Текст фигуры",
  ): void {
    const textarea = document.createElement("textarea");
    textarea.setAttribute("aria-label", label);
    textarea.spellcheck = false;
    // Sized to the words by positionTextarea, not to the default two rows.
    textarea.rows = 1;
    textarea.value = value;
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
      textRendering: TEXT_RENDERING,
      zIndex: "1",
    });
    const oneLine = lines === "one-line";
    if (oneLine) {
      textarea.value = value.replace(/\s*\n\s*/g, " ");
      textarea.style.whiteSpace = "pre";
    }
    textarea.addEventListener("input", () => {
      if (oneLine && /\n/.test(textarea.value)) {
        const at = textarea.selectionStart;
        textarea.value = textarea.value.replace(/\n/g, " ");
        textarea.setSelectionRange(at, at);
      }
      write(textarea.value);
      this.positionTextarea();
    });
    textarea.addEventListener("keydown", (event) => {
      if (
        event.key === "Escape" ||
        (event.key === "Enter" &&
          (oneLine || (lines === "enter" && !event.shiftKey) || event.metaKey || event.ctrlKey))
      ) {
        if (event.isComposing) return;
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
    // A frame's name longer than its room: the caret at its end in view.
    if (oneLine) textarea.scrollLeft = textarea.scrollWidth;
  }

  // A bundle's own words typed in place, on its trunk (double-click on the
  // trunk, Enter with the bundle selected whole, the panel's «Подпись»):
  // written into its settings as they are typed; the session one undo step.
  startBundleLabel(block: string): void {
    const bundle = this.bundles.bundles.get(block);
    if (!bundle?.label || this.locked || this.agentLocked(block)) return;
    this.finishEditing();
    this.cancelInteraction();
    this.selectedIds = [...bundle.members];
    this.editingBundle = block;
    this.history?.step();
    this.openTextField(
      bundle.settings.label ?? "",
      "enter",
      (text) => {
        const current = this.bundles.bundles.get(block)?.settings ?? bundle.settings;
        const { label: _old, ...rest } = current;
        updateBundle(this.doc, block, text.trim() === "" ? rest : { ...rest, label: text });
      },
      "Подпись пучка",
    );
  }

  // A block's label: formatted text in a contenteditable element, read back
  // into paragraphs on every change (the page's toolbar formats it).
  private startRichEditing(node: StyledNode, selectAll = false): void {
    const editable = document.createElement("div");
    editable.contentEditable = "true";
    editable.setAttribute("role", "textbox");
    editable.setAttribute("aria-multiline", "true");
    editable.setAttribute("aria-label", node.type === "text" ? "Текст" : "Текст блока");
    editable.className = "rich-editor";
    editable.spellcheck = false;
    editable.innerHTML = richToHtml(node.rich ?? richFromPlain(node.text));
    Object.assign(editable.style, {
      position: "absolute",
      margin: "0",
      padding: "0",
      border: "none",
      outline: "none",
      background: "transparent",
      whiteSpace: "pre-wrap",
      overflowWrap: "anywhere",
      textRendering: TEXT_RENDERING,
      zIndex: "1",
    });
    editable.addEventListener("input", () => this.typeSmart(this.commitRichEdit()));
    // A press on a task's box ticks it.
    editable.addEventListener("mousedown", (event) => {
      const task = taskBoxAt(editable, event.target, event.clientX);
      if (task) {
        event.preventDefault();
        toggleTask(task);
        this.commitRichEdit();
      }
    });
    editable.addEventListener("keydown", (event) => {
      if (this.smartKeyDown(event)) return;
      // Esc or ⌘/Ctrl+Enter leaves editing; Enter is a new line.
      if (
        !event.isComposing &&
        (event.key === "Escape" || (event.key === "Enter" && (event.metaKey || event.ctrlKey)))
      ) {
        event.preventDefault();
        this.finishEditing();
      }
    });
    // Pasted text comes in plain (formatting from elsewhere is not ours).
    editable.addEventListener("paste", (event) => {
      event.preventDefault();
      const text = event.clipboardData?.getData("text/plain") ?? "";
      document.execCommand("insertText", false, text);
    });
    // Focus moving into the page's text toolbar (or its popovers) keeps editing.
    editable.addEventListener("blur", (event) => {
      const next = event.relatedTarget;
      if (next instanceof Element && next.closest("[data-text-toolbar]")) {
        return;
      }
      this.finishEditing();
    });
    this.textarea = editable;
    this.host.appendChild(editable);
    this.render();
    this.emit();
    editable.focus();
    // Caret at the end (or the words selected).
    const range = document.createRange();
    range.selectNodeContents(editable);
    if (!selectAll) range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  // Writes the block text being edited (after typing or a toolbar command);
  // its plain words (null when nothing is edited).
  commitRichEdit(): string | null {
    const editable = this.textarea;
    const node = this.nodes.find((candidate) => candidate.id === this.editingId);
    if (!(editable instanceof HTMLDivElement) || !node) {
      return null;
    }
    const rich = richFromDom(editable, textColorCss(this.drawn(node).style), node.style.fontSize);
    const words = richPlain(rich);
    // An instance's words are its component's (pushed when editing ends).
    this.followMaster(node, { text: words, rich: hasFormatting(rich) ? rich : null });
    updateNodeRich(this.doc, node.id, hasFormatting(rich) ? rich : null, words);
    this.pushMasters();
    // An auto-sized sticker grows (and shrinks) with its text, as the canvas
    // lays it out (as when it is picked).
    if (node.type === "sticker" && node.note?.size === "auto") {
      const words = richLabelLayout(node, rich).layout.height;
      const height = autoHeight(node.note, words);
      if (height !== node.height) updateNode(this.doc, node.id, { height });
    }
    // A text's box follows its words as they are typed (text-element.ts).
    if (node.type === "text") {
      const size = textElementSize({ ...node, rich, text: words });
      if (sizeChanged(node, size)) updateNode(this.doc, node.id, size);
    }
    this.positionTextarea();
    return words;
  }

  // --- the smart block (smart-block.ts) ---

  // The name typed so far: the list follows it; a second line ends the name
  // (the list goes for this editing session).
  private typeSmart(words: string | null): void {
    const smart = this.smart;
    if (!smart || smart.done || words === null) return;
    if (words.includes("\n")) {
      smart.done = true;
      // Back to the block's own layout (no icon place).
      this.positionTextarea();
      this.render();
    } else if (words !== smart.text || !smart.typed) {
      smart.text = words;
      smart.typed = true;
      smart.active = 0;
    }
    this.emit();
  }

  // Whether the block being edited is still choosing its type (a block just
  // made, until a type, a second line or the end of editing).
  private smartOpen(): boolean {
    const smart = this.smart;
    return !!smart && !smart.done && smart.id === this.editingId;
  }

  // The components and catalog blocks listed for the name typed (none: no list).
  private smartList(): SmartOption[] {
    const smart = this.smart;
    return smart?.typed && !smart.done && smart.id === this.editingId
      ? this.smartChoicesFor(smart.text)
      : [];
  }

  // ↑↓ and Tab while the list is up (the field gets every other key).
  private smartKeyDown(event: KeyboardEvent): boolean {
    const smart = this.smart;
    if (!smart || event.isComposing || event.altKey || event.metaKey || event.ctrlKey) {
      return false;
    }
    if (event.shiftKey && event.key !== "Tab") return false;
    const options = this.smartList();
    if (options.length === 0 || (event.key === "Tab" && event.shiftKey)) return false;
    const result = smartChoiceKey(event.key, smart.active, options);
    if (!result) return false;
    event.preventDefault();
    if ("active" in result) {
      smart.active = result.active;
      this.emit();
    } else {
      this.chooseSmart("apply" in result ? result.apply : options.length);
    }
    return true;
  }

  // A row of the list chosen (Tab, Enter on a component, a click): a
  // component makes the block its instance (editing ends: its words are the
  // master's); a catalog block gives the block its form, style, name and
  // icon and typing goes on after the name; the last row («просто текст»)
  // keeps it as it is. The list goes either way.
  chooseSmart(index: number): void {
    const smart = this.smart;
    const option = this.smartList()[index];
    if (!smart || smart.done) return;
    smart.done = true;
    if (option?.kind === "component") {
      this.finishEditing();
      this.makeInstance(smart.id, option.component);
    } else if (option) this.applySmart(smart.id, option.block);
    // The icon's place goes (the block's own layout again).
    if (this.editingId === smart.id) {
      this.positionTextarea();
      this.render();
    }
    this.emit();
  }

  private applySmart(id: string, block: CatalogBlock): void {
    const editable = this.textarea;
    if (!(editable instanceof HTMLDivElement) || this.locked || this.editingId !== id) return;
    // Catalog blocks are drawn with the library's forms.
    this.doc.transact(() => {
      writeNodeFields(this.doc, id, { type: "shape", kind: block.kind });
      updateNodeStyle(this.doc, id, this.catalogStyle(block.kind, block.preset));
    });
    this.shapeKind = block.kind;
    // The name in the field, the caret after it.
    editable.textContent = block.name;
    const range = document.createRange();
    range.selectNodeContents(editable);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    this.commitRichEdit();
  }

  // The block text being edited with formatting (for the page's toolbar).
  richEditingElement(): HTMLDivElement | null {
    return this.textarea instanceof HTMLDivElement ? this.textarea : null;
  }

  private editingSticker(): StickerColor | null {
    const node = this.nodes.find((candidate) => candidate.id === this.editingId);
    return node?.type === "sticker" ? (node.note?.color ?? "yellow") : null;
  }

  // The style of the block being edited and the zoom (screen px per world px).
  // On the dark desk the style as drawn there (desk.ts), so the field, the
  // text toolbar and what is read back from the field share its colours.
  editingStyle(): NodeStyle {
    const node = this.nodes.find((candidate) => candidate.id === this.editingId);
    return node ? this.drawn(node).style : DEFAULT_STYLE;
  }

  get zoom(): number {
    return this.camera.zoom;
  }

  // The font size of the block being edited (its label's own).
  editingFontSize(): number {
    const node = this.nodes.find((candidate) => candidate.id === this.editingId);
    return node?.style.fontSize ?? DEFAULT_STYLE.fontSize;
  }

  // The selection's box on screen (the agent's command bar goes under it).
  selectionScreenBox(): Box | null {
    const ids = new Set(this.selectedIds);
    const box = unionBounds(
      this.nodes.filter((node) => ids.has(node.id)).map((node) => nodeBounds(node)),
    );
    return box ? this.screenBox(box) : null;
  }

  // The top of a top-level frame's name on screen as last drawn (its sheet
  // caption and the agent's tag share that line), null when none shows: the
  // frame's mini bar goes above it.
  frameLabelTop(id: string): number | null {
    return this.frameLabelRects.get(id)?.y ?? null;
  }

  // The block being edited, on screen (the toolbar goes above it).
  editingScreenBox(): Box | null {
    const node = this.nodes.find((candidate) => candidate.id === this.editingId);
    return node ? this.screenBox(nodeBounds(node)) : null;
  }

  // Ends text editing (the toolbar's Esc).
  stopEditing(): void {
    this.finishEditing();
  }

  private finishEditing(): void {
    // Removing the focused field blurs it, which finishes editing again: by
    // then the field is no longer ours, so that call does nothing.
    const editedId = this.editingId;
    const textarea = this.dropEditingField();
    if (!textarea) {
      return;
    }
    // A text left without words goes; a new one leaves no undo step.
    const edited = editedId ? this.byId.get(editedId) : undefined;
    const fresh = this.newText === editedId;
    this.newText = null;
    if (edited?.type === "text" && !edited.text.trim() && !this.locked) {
      deleteNode(this.doc, edited.id);
      this.selectedIds = this.selectedIds.filter((id) => id !== edited.id);
      if (fresh) this.history?.discard();
    }
    this.history?.step();
    // Words typed into an instance go to its component now.
    this.pushMasters();
    this.render();
    this.emit();
  }

  // Takes the editing field off the page, once (its words are in the
  // document already: they are written as they are typed). Null when there
  // is none.
  private dropEditingField(): HTMLElement | null {
    const textarea = this.textarea;
    if (!textarea) {
      return null;
    }
    this.textarea = null;
    this.editingId = null;
    this.editingBundle = null;
    this.smart = null;
    textarea.remove();
    return textarea;
  }

  // Keeps the editing field over the label, laid out as the canvas lays the
  // label out (render.ts `labelLayout`): the same box, font, line height and
  // alignment, scaled with the zoom, its top at the words' top and as tall as
  // they are (to the fraction) — taller only when the browser wraps them into
  // more lines. The field paints nothing: a line's label keeps its patch on
  // the canvas, sized to the words.
  private positionTextarea(): void {
    const textarea = this.textarea;
    // A bundle's words: as a line's label on its trunk's stretch.
    const bundle = this.editingBundle ? this.bundles.bundles.get(this.editingBundle) : undefined;
    const node = bundle
      ? bundleLabelLine(
          bundle,
          this.byId.get(bundle.members[0] ?? ""),
          textarea instanceof HTMLTextAreaElement ? textarea.value : undefined,
        )
      : this.nodes.find((candidate) => candidate.id === this.editingId);
    if (!textarea || !node) {
      return;
    }
    if (node.type === "frame") {
      this.positionFrameName(textarea, node);
      return;
    }
    // On the dark desk its colours as drawn there (desk.ts).
    const { style } = this.drawn(node);
    const zoom = this.camera.zoom;
    // While its type is chosen, after the place of the type's icon.
    const laid = labelLayout(this.smartOpen() ? smartLook(node) : node);
    // The words' colour as the canvas draws them, translucent ones as faint
    // (pieces of formatted text with a colour of their own keep theirs, and
    // richFromDom does not take the label's colour, alpha and all, for a mark).
    const alpha = colorAlpha(style.textColor);
    const color =
      node.type === "line"
        ? withAlpha(toCss(resolveColor(style.textColor, false)), alpha)
        : textColorCss(style);
    Object.assign(textarea.style, {
      left: `${worldToScreen(this.camera, laid.box).x}px`,
      width: `${laid.box.width * zoom}px`,
      fontFamily: FONT_STACKS[style.fontFamily],
      fontSize: `${style.fontSize * zoom}px`,
      lineHeight: String(style.lineHeight),
      fontWeight: style.bold ? "600" : "400",
      fontStyle: style.italic ? "italic" : "normal",
      textDecoration: style.underline ? "underline" : "none",
      textAlign: laid.align,
      color,
      background: "transparent",
    });
    // An auto-width text grows with its words as they are typed: the field
    // never wraps them (the canvas lays them out on one line each too).
    if (node.type === "text" && textarea instanceof HTMLDivElement) {
      textarea.style.whiteSpace = node.autoWidth ? "pre" : "pre-wrap";
    }
    // Links fade with the words too (index.css `.rich-editor a`).
    textarea.style.setProperty("--text-alpha", String(alpha));
    // Sized pieces of formatted text are in world px × this (rich-dom.ts).
    textarea.style.setProperty("--u", `${zoom}px`);
    // The label's space after each paragraph (index.css `.rich-editor`).
    textarea.style.setProperty("--para", `${style.paragraphSpacing * zoom}px`);
    const laidHeight = laid.height * zoom;
    textarea.style.height = `${laidHeight}px`;
    // What the field holds overflows it when the browser wraps the words
    // into more lines than the canvas: then it grows (scrollHeight is whole
    // px, so a fraction more is no other line).
    const height = textarea.scrollHeight > laidHeight + 1 ? textarea.scrollHeight : laidHeight;
    const origin =
      height === laidHeight
        ? laid.origin
        : blockOrigin(laid.box, laid.width, height / zoom, laid.align, laid.vertical);
    textarea.style.height = `${height}px`;
    // On the label's baseline (the browser centres glyphs by other metrics).
    const top = worldToScreen(this.camera, origin).y + baselineShift(laid.style, zoom);
    textarea.style.top = `${top}px`;
  }

  // A frame's name being renamed: where its label is drawn (renderFrameLabels),
  // in its font, as tall as it and as wide as the words with room for the
  // caret, within the frame's width (longer words scroll in it, the caret
  // kept in view by the browser); the field paints nothing.
  private positionFrameName(field: HTMLElement, frame: StyledNode & ShapeNode): void {
    const label = this.frameLabelTexts.get(frame.id);
    const style = label?.style ?? frameLabelStyle("600", this.ring);
    const height = label?.height ?? CanvasTextMetrics.measureText("Фрейм", style).height;
    const corner = worldToScreen(this.camera, { x: frame.x, y: frame.y });
    const place = frameLabelPlace(corner, frame.width * this.camera.zoom, height);
    const words = field instanceof HTMLTextAreaElement ? field.value : (field.textContent ?? "");
    const width = CanvasTextMetrics.measureText(words, style).width;
    Object.assign(field.style, {
      left: `${place.x}px`,
      top: `${place.y + baselineShift(style, 1)}px`,
      width: `${frameNameFieldWidth(place, width)}px`,
      height: `${height}px`,
      fontFamily: FONT_STACKS.sans,
      fontSize: `${FRAME_LABEL_SIZE}px`,
      lineHeight: `${height}px`,
      fontWeight: String(style.fontWeight),
      fontStyle: "normal",
      textDecoration: "none",
      textAlign: "left",
      color: toCss(this.ring),
      background: "transparent",
    });
  }

  private renderPreview(): void {
    const interaction = this.interaction;
    this.preview.root.visible = interaction.kind === "draw";
    if (interaction.kind === "draw") {
      // Resolved like a real node, so attached ends and routes show while
      // drawing (only lines change by it).
      const node = this.draftNode(interaction);
      const draft = node.type === "line" ? resolveConnectors([...this.nodes, node]).at(-1) : node;
      if (draft?.type === "text") {
        // A text being drawn: its box, dashed in the ring colour.
        this.preview.draw(
          {
            ...draft,
            type: "rect",
            style: {
              ...draft.style,
              strokeStyle: "dashed",
              strokeWidth: 1,
              strokeColor: `#${this.ring.toString(16).padStart(6, "0")}`,
            },
          },
          false,
          { alpha: 1 },
        );
      } else if (draft) {
        // A container is drawn as it will be (it is see-through already).
        this.preview.draw(draft, false, { alpha: draft.type === "container" ? 1 : 0.6 });
      }
    }
  }

  // Selection outlines, handles and the marquee are drawn in screen space so
  // they keep their size at any zoom. Handles only for a single node.
  // Names above top-level frames: screen-sized text at the frame's top-left
  // corner (blue when the frame is selected), hidden while being renamed.
  private renderFrameLabels(): void {
    const frames = this.nodes.filter(
      (node): node is StyledShape => node.type === "frame" && !this.tree.parent.has(node.id),
    );
    const alive = new Set(frames.map((frame) => frame.id));
    for (const [id, text] of this.frameLabelTexts) {
      if (!alive.has(id)) {
        text.destroy();
        this.frameLabelTexts.delete(id);
      }
    }
    // Above a sheet whose bounds are shown, at its right: «A3 · альбом ·
    // поля 10 мм».
    for (const [id, text] of this.sheetCaptions) {
      const frame = frames.find((candidate) => candidate.id === id);
      if (!frame?.sheetBounds) {
        text.destroy();
        this.sheetCaptions.delete(id);
      }
    }
    // While moving nodes: the frame they would be dropped into gets its name
    // on a ring-coloured chip.
    const dropTarget = this.dropHighlight();
    this.frameLabelChip.clear();
    for (const tag of this.agentTagTexts.values()) tag.visible = false;
    const rects = new Map<string, Box>();
    for (const frame of frames) {
      let text = this.frameLabelTexts.get(frame.id);
      if (!text) {
        text = new Text({ text: "" });
        this.frameLabelTexts.set(frame.id, text);
        this.frameLabels.addChild(text);
      }
      // (Not while its stamp or legend is picked on its own.)
      const selected =
        this.selectedIds.includes(frame.id) && this.selectedSheetPart()?.frame.id !== frame.id;
      const dropping = frame.id === dropTarget;
      // Muted, in the ring colour when selected.
      const fill = dropping ? 0xffffff : selected ? this.ring : this.surface.frameLabel;
      const fontWeight = selected || dropping ? "600" : "500";
      if (text.style.fill !== fill || text.style.fontWeight !== fontWeight) {
        text.style = frameLabelStyle(fontWeight, fill);
      }
      // No wider than the frame on screen, so neighbours' names never overlap.
      const width = frame.width * this.camera.zoom;
      const corner = worldToScreen(this.camera, { x: frame.x, y: frame.y });
      // The sheet's format at the right, where the name leaves room for it
      // (or the agent's tag, while its new frame is outlined).
      const tag = this.placeAgentTag(frame, corner, width);
      const caption = tag?.width || this.placeSheetCaption(frame, corner, width);
      const sheetCaption = this.sheetCaptions.get(frame.id);
      if (tag && sheetCaption) sheetCaption.visible = false;
      const name = this.fitFrameLabel(
        frame.text.trim().split("\n")[0] || "Фрейм",
        caption ? width - caption - SHEET_CAPTION_GAP : width,
        text.style,
      );
      if (text.text !== name) text.text = name;
      text.resolution = window.devicePixelRatio || 1;
      const place = frameLabelPlace(corner, width, text.height);
      // Beside the agent's tag, above its outline.
      text.position.set(place.x, tag ? tag.middle - text.height / 2 : place.y);
      // While renamed the field takes the words' place (positionTextarea).
      text.visible = frame.id !== this.editingId && name !== "";
      if (dropping && text.visible) {
        this.frameLabelChip
          .roundRect(text.x - 8, text.y - (20 - text.height) / 2 - 2, text.width + 16, 20, 5)
          .fill({ color: this.ring });
        text.position.y -= 2;
      }
      if (text.visible) {
        rects.set(frame.id, { x: text.x, y: text.y, width: text.width, height: text.height });
      }
    }
    this.frameLabelRects = rects;
  }

  private readonly sheetCaptions = new Map<string, Text>();

  // The agent's new frame (while outlined): «✦ Новый фрейм · агент» on a
  // green tag over its top-right corner (agent-marks.ts `agentFrameTag`);
  // its width on screen and the middle of its height, null when the frame
  // has none or no room for it.
  private placeAgentTag(
    frame: StyledShape,
    corner: Point,
    width: number,
  ): { width: number; middle: number } | null {
    if (!this.marks.isNewFrame(frame.id)) return null;
    let text = this.agentTagTexts.get(frame.id);
    if (!text) {
      text = new Text({
        text: `✦ ${AGENT_FRAME_LABEL}`,
        style: new TextStyle({
          fontFamily: FONT_STACKS.sans,
          fontSize: 11.5,
          fontWeight: "600",
          fill: 0xffffff,
        }),
      });
      this.agentTagTexts.set(frame.id, text);
      this.frameLabels.addChild(text);
    }
    text.resolution = window.devicePixelRatio || 1;
    const box = agentFrameTag(
      { x: corner.x, y: corner.y, width, height: frame.height * this.camera.zoom },
      text.width,
    );
    if (box.width + SHEET_CAPTION_GAP + SHEET_CAPTION_NAME > width) return null;
    this.frameLabelChip
      .roundRect(box.x, box.y, box.width, box.height, 5)
      .fill({ color: AGENT_MARK_COLOR });
    text.position.set(box.x + (box.width - text.width) / 2, box.y + (box.height - text.height) / 2);
    text.visible = true;
    return { width: box.width - AGENT_FRAME_PAD, middle: box.y + box.height / 2 };
  }

  // A sheet's caption above its top-right corner while its bounds are shown
  // (its width on screen, 0 when there is none or no room for it beside the
  // name).
  private placeSheetCaption(frame: StyledShape, corner: Point, width: number): number {
    if (!frame.sheetBounds) return 0;
    let text = this.sheetCaptions.get(frame.id);
    if (!text) {
      text = new Text({ text: "", style: frameLabelStyle("500", this.surface.frameLabel) });
      this.sheetCaptions.set(frame.id, text);
      this.frameLabels.addChild(text);
    }
    if (text.style.fill !== this.surface.frameLabel) {
      text.style = frameLabelStyle("500", this.surface.frameLabel);
    }
    const words = sheetCaption(
      frame.format ?? "custom",
      frameOrientation(frame),
      frame.printMargins ?? PRINT_MARGINS.default,
    );
    if (text.text !== words) text.text = words;
    text.resolution = window.devicePixelRatio || 1;
    const place = frameLabelPlace(corner, width, text.height);
    text.position.set(corner.x + width - text.width, place.y);
    // Beside a name of a few letters at least.
    text.visible = text.width + SHEET_CAPTION_GAP + SHEET_CAPTION_NAME <= width;
    return text.visible ? text.width : 0;
  }

  // A frame's name cut with an ellipsis to `maxWidth` screen px (cached:
  // labels are refitted on every zoom step).
  private readonly frameLabelFits = new Map<string, string>();
  private fitFrameLabel(name: string, maxWidth: number, style: TextStyle): string {
    const key = `${style.fontWeight}|${Math.floor(maxWidth)}|${name}`;
    let fitted = this.frameLabelFits.get(key);
    if (fitted === undefined) {
      if (this.frameLabelFits.size > 2000) this.frameLabelFits.clear();
      fitted = ellipsize(
        name,
        Math.floor(maxWidth),
        (s) => CanvasTextMetrics.measureText(s, style).width,
      );
      this.frameLabelFits.set(key, fitted);
    }
    return fitted;
  }

  // The selected blocks' replicas or badges changed (null: none).
  setBlockMeta(patch: { replicas?: Replicas | null; badges?: BlockBadges | null }): void {
    const blocks = this.selectedNodes().filter((node) => this.plusBlock(node.id));
    if (blocks.length === 0 || this.locked) return;
    this.history?.step(`meta:${Object.keys(patch).join(",")}`);
    // A null field reads as none (doc.ts parses it away).
    this.doc.transact(() => {
      for (const node of blocks) updateNode(this.doc, node.id, patch as GeometryPatch);
    });
  }

  // --- block ports (sheet 11) ---

  private selectedPort: { nodeId: string; portId: string } | null = null;
  // «Добавить порт»: where a click on the selected block's edge would add one.
  private addPortSpot: { nodeId: string; side: Side; t: number } | null = null;

  private selectedPortInfo(): (BlockPort & { lines: string[] }) | null {
    const selected = this.selectedPort;
    if (!selected || this.selectedIds.length !== 1 || this.selectedIds[0] !== selected.nodeId) {
      return null;
    }
    const port = this.portOf(selected.nodeId, selected.portId);
    return port ? { ...port, lines: this.portLines(selected.nodeId, selected.portId) } : null;
  }

  private portOf(nodeId: string, portId: string): BlockPort | null {
    const node = this.nodes.find((candidate) => candidate.id === nodeId);
    return (node?.type !== "line" && node?.ports?.find((port) => port.id === portId)) || null;
  }

  // The port under a world point (topmost block first).
  private portAt(world: Point): { nodeId: string; portId: string } | null {
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const node = this.nodes[i] as StyledNode;
      if (node.type === "line" || !node.ports?.length || this.agentLocked(node.id)) continue;
      const hit = this.shapes
        .get(node.id)
        ?.portBoxes.find(
          ({ box }) =>
            world.x >= box.x &&
            world.x <= box.x + box.width &&
            world.y >= box.y &&
            world.y <= box.y + box.height,
        );
      if (hit) return { nodeId: node.id, portId: hit.id };
    }
    return null;
  }

  // A spot on the single selected block's edge for a new port (not on a
  // handle, not on a port).
  private addPortAt(screen: Point): { nodeId: string; side: Side; t: number } | null {
    const node = this.plusBlock(this.selectedIds.length === 1 ? this.selectedIds[0] : undefined);
    if (!node || this.editingId || this.selectedPort || this.handleAt(screen)) return null;
    const world = screenToWorld(this.camera, screen);
    const spot = nearestSide(nodeBounds(node), world);
    if (spot.distance * this.camera.zoom > ADD_PORT_REACH) return null;
    if (this.portAt(world)) return null;
    return { nodeId: node.id, side: spot.side, t: spot.t };
  }

  private updateAddPort(screen: Point): void {
    const next = this.locked || this.tool !== "select" ? null : this.addPortAt(screen);
    if (JSON.stringify(next) !== JSON.stringify(this.addPortSpot)) {
      this.addPortSpot = next;
      this.render();
    }
  }

  private renderAddPort(): void {
    this.addPortHint.visible = false;
    const spot = this.addPortSpot;
    const node = spot && this.plusBlock(spot.nodeId);
    if (!spot || !node || this.interaction.kind !== "idle") return;
    const p = worldToScreen(this.camera, sidePoint(node, spot.side, spot.t));
    this.overlay.circle(p.x, p.y, 9).fill({ color: this.ring, alpha: 0.18 });
    this.overlay.circle(p.x, p.y, 5).fill({ color: this.ring });
    this.addPortHint.visible = true;
    this.addPortHint.position.set(Math.round(p.x + 15), Math.round(p.y - 12));
  }

  // A new port on a block's side (selected straight away).
  addPort(nodeId: string, side: Side, t: number): void {
    const node = this.plusBlock(nodeId);
    if (!node || this.locked || (node.ports?.length ?? 0) >= MAX_PORTS) return;
    const port: BlockPort = { id: crypto.randomUUID(), side, t: Math.round(t * 20) / 20 };
    this.history?.step();
    updateNode(this.doc, nodeId, { ports: [...(node.ports ?? []), port] });
    this.selectedIds = [nodeId];
    this.selectedPort = { nodeId, portId: port.id };
    this.addPortSpot = null;
    this.render();
    this.emit();
  }

  // The selected port's number, protocol or side changed.
  setPort(patch: Partial<Omit<BlockPort, "id">>): void {
    const selected = this.selectedPort;
    const node = selected && this.plusBlock(selected.nodeId);
    if (!selected || !node || this.locked) return;
    this.history?.step(`port:${Object.keys(patch).join(",")}`);
    const ports = (node.ports ?? []).map((port) => {
      if (port.id !== selected.portId) return port;
      const next = { ...port, ...patch };
      for (const key of ["number", "protocol"] as const) {
        if (!next[key]) delete next[key];
      }
      return next;
    });
    this.doc.transact(() => {
      updateNode(this.doc, node.id, { ports });
      // Lines on the port follow it to its new side.
      if (patch.side) {
        for (const line of this.nodes) {
          if (line.type !== "line") continue;
          for (const key of ["startBinding", "endBinding"] as const) {
            const binding = line[key];
            if (binding?.nodeId === node.id && binding.port === selected.portId) {
              updateNode(this.doc, line.id, { [key]: { ...binding, side: patch.side } });
            }
          }
        }
      }
    });
  }

  // Removes the selected port; lines on it stay attached to the block.
  deletePort(): void {
    const selected = this.selectedPort;
    const node = selected && this.plusBlock(selected.nodeId);
    if (!selected || !node || this.locked) return;
    this.history?.step();
    this.doc.transact(() => {
      updateNode(this.doc, node.id, {
        ports: (node.ports ?? []).filter((port) => port.id !== selected.portId),
      });
      for (const line of this.nodes) {
        if (line.type !== "line") continue;
        for (const key of ["startBinding", "endBinding"] as const) {
          const binding = line[key];
          if (binding?.nodeId === node.id && binding.port === selected.portId) {
            const { port: _port, ...rest } = binding;
            updateNode(this.doc, line.id, { [key]: rest });
          }
        }
      }
    });
    this.selectedPort = null;
    this.render();
    this.emit();
  }

  // Among `nodes`: the ports lines are on, by block (drawn filled), and what
  // each such line shows by its ends there (block-ports.ts `portTag`).
  private portDecor(nodes: readonly StyledNode[]): {
    used: Map<string, string[]>;
    tags: Map<string, { start?: string; end?: string }>;
  } {
    const used = new Map<string, string[]>();
    const tags = new Map<string, { start?: string; end?: string }>();
    const blocks = new Map(nodes.map((node) => [node.id, node]));
    for (const node of nodes) {
      if (node.type !== "line") continue;
      for (const [end, binding] of [
        ["start", node.startBinding],
        ["end", node.endBinding],
      ] as const) {
        if (!binding?.port) continue;
        used.set(binding.nodeId, [...(used.get(binding.nodeId) ?? []), binding.port]);
        const block = blocks.get(binding.nodeId);
        const port =
          block && block.type !== "line"
            ? block.ports?.find((candidate) => candidate.id === binding.port)
            : undefined;
        const tag = port && portTag(port, node.text);
        if (tag) tags.set(node.id, { ...tags.get(node.id), [end]: tag });
      }
    }
    return { used, tags };
  }

  // The lines on a port, as «Airflow → Postgres · SQL».
  private portLines(nodeId: string, portId: string): string[] {
    const name = (id: string | undefined) => {
      const node = id ? this.nodes.find((candidate) => candidate.id === id) : undefined;
      return node ? layerName(node) : "точка";
    };
    return this.nodes.flatMap((line) =>
      line.type === "line" &&
      [line.startBinding, line.endBinding].some(
        (binding) => binding?.nodeId === nodeId && binding.port === portId,
      )
        ? [
            `${name(line.startBinding?.nodeId)} → ${name(line.endBinding?.nodeId)}${line.text.trim() ? ` · ${line.text.trim().split("\n")[0]}` : ""}`,
          ]
        : [],
    );
  }

  // «Связь» on the block's mini bar: a line from the block follows the
  // pointer; the next click ends it (on a block: attached to it).
  connectFrom(id: string): void {
    const node = this.plusBlock(id);
    if (!node || this.locked) return;
    this.finishEditing();
    this.tool = "line";
    const start = boxCenter(nodeBounds(node));
    this.interaction = {
      kind: "draw",
      pointerId: RUBBER_BAND,
      tool: "line",
      start,
      current: this.lastPointer ? screenToWorld(this.camera, this.lastPointer) : start,
      startBinding: { nodeId: node.id, side: null },
      endBinding: null,
    };
    this.render();
    this.emit();
  }

  // Something is being dragged (the mini bar keeps out of the way).
  get busy(): boolean {
    return this.interaction.kind !== "idle" && this.interaction.kind !== "plus";
  }

  // --- «+» round a block (17.7) and what a hover shows (hover.ts) ---

  // The block whose «+» are shown for the pointer, and the «+» under it.
  private plus: { id: string; side: Side | null } | null = null;
  // The pointer's rest on a block not yet shown (hover.ts nextPlus).
  private plusState: PlusState = NO_PLUS;
  private plusTimer: ReturnType<typeof setTimeout> | null = null;
  // Where a block's «+» sit, kept while the scene, view and block stay.
  private plusMemo: {
    key: string;
    nodes: readonly StyledNode[];
    camera: Camera;
    places: Partial<Record<Side, Point>>;
  } | null = null;
  // What a press under the pointer would pick (outlined): a node, and the
  // ids it picks (its group's).
  private pointerHover: { id: string; ids: string[] } | null = null;
  // The blocks drawn lifted while dragged (`renderLift`).
  private lifted = new Set<string>();

  // The single selected block (its «+» show without a rest), if any.
  private selectedBlockId(): string | null {
    const id = this.selectedIds.length === 1 ? this.selectedIds[0] : undefined;
    return this.plusBlock(id) && !this.selectedPort ? (id as string) : null;
  }

  // The block whose «+» are drawn: the pointer's, else the selected one;
  // none while editing text or a diagram, for other tools or for viewers.
  private plusTarget(): (StyledNode & ShapeNode) | null {
    if (this.locked || this.tool !== "select" || this.editingId || this.diagramEditing) {
      return null;
    }
    return this.plusBlock(this.plus?.id) ?? this.plusBlock(this.selectedBlockId() ?? undefined);
  }

  // Where a block's «+» sit (screen, hover.ts plusPlaces): outside each side,
  // off what is drawn there (lines with their heads and labels, other blocks
  // — a ring's width clear —, containers' and frames' borders and names);
  // none round a block too small on screen. The selected block's top one is
  // left out: its mini bar is there.
  private plusPoints(node: StyledNode & ShapeNode): Partial<Record<Side, Point>> {
    const skip: Side[] = node.id === this.selectedBlockId() ? ["top"] : [];
    const key = `${node.id}|${skip.join()}`;
    const memo = this.plusMemo;
    if (memo && memo.key === key && memo.nodes === this.nodes && memo.camera === this.camera) {
      return memo.places;
    }
    const size = plusSize(this.camera.zoom);
    const box = this.screenBox(nodeBounds(node));
    const reach = size.offset + 3 * size.radius + 8;
    const near = {
      x: box.x - reach,
      y: box.y - reach,
      width: box.width + 2 * reach,
      height: box.height + 2 * reach,
    };
    const paths: Point[][] = [];
    const boxes: Box[] = [...this.frameLabelRects.values()].filter((rect) => overlaps(rect, near));
    const blocks: Box[] = [];
    const borders: Box[] = [];
    for (const other of this.nodes) {
      if (other.id === node.id || !overlaps(this.screenBox(drawExtent(other)), near)) continue;
      if (other.type === "line") {
        paths.push(linePath(other).map((p) => worldToScreen(this.camera, p)));
        const patch = other.text.trim() ? this.shapes.get(other.id)?.labelPatch : null;
        if (patch) boxes.push(this.screenBox(patch));
      } else if (other.type === "container" || other.type === "frame") {
        borders.push(this.screenBox(nodeBounds(other)));
        const tag = containerTagBox(other, this.containers.draws.get(other.id)?.below ?? false);
        if (tag) boxes.push(this.screenBox(tag));
      } else {
        // A block the block lies on (a plain rectangle used as a backdrop,
        // as draw.io imports draw them) is kept clear of like a container's
        // border, not as a neighbour: its every side would be taken.
        const otherBox = this.screenBox(nodeBounds(other));
        (boxHolds(otherBox, box) ? borders : blocks).push(otherBox);
      }
    }
    const places = plusPlaces(box, size, { paths, boxes, blocks, borders }, skip);
    this.plusMemo = { key, nodes: this.nodes, camera: this.camera, places };
    return places;
  }

  private plusBlock(id: string | undefined): (StyledNode & ShapeNode) | null {
    const node = id ? this.nodes.find((candidate) => candidate.id === id) : undefined;
    return node ? this.asBlock(node) : null;
  }

  // The node as a block (a rect, ellipse, triangle or library shape) others'
  // agents do not hold; null for anything else.
  private asBlock(node: StyledNode): (StyledNode & ShapeNode) | null {
    return (node.type === "rect" ||
      node.type === "ellipse" ||
      node.type === "triangle" ||
      node.type === "shape") &&
      !this.agentLocked(node.id)
      ? node
      : null;
  }

  // The «+» under the pointer (of the block whose «+» are drawn).
  private plusAt(screen: Point): { id: string; side: Side } | null {
    const node = this.plusTarget();
    if (!node) return null;
    const side = plusUnder(this.plusPoints(node), plusSize(this.camera.zoom), screen);
    return side ? { id: node.id, side } : null;
  }

  // Whether a screen point is round a block within its «+» (its box grown to
  // their far edge).
  private inPlusReach(node: StyledNode & ShapeNode, screen: Point): boolean {
    const b = this.screenBox(nodeBounds(node));
    const size = plusSize(this.camera.zoom);
    const reach = size.offset + size.radius + 2;
    return (
      screen.x >= b.x - reach &&
      screen.x <= b.x + b.width + reach &&
      screen.y >= b.y - reach &&
      screen.y <= b.y + b.height + reach
    );
  }

  // The «+» follow the block under the pointer — at once for the selected
  // block, after a rest for another (hover.ts nextPlus) — and stay while it
  // is on one of them; a «+» under the pointer keeps its own block.
  private updatePlus(screen: Point): void {
    let hovered: string | null = null;
    let side: Side | null = null;
    if (!this.locked && this.tool === "select" && !this.editingId && !this.diagramEditing) {
      const on = this.plusAt(screen);
      if (on) {
        hovered = on.id;
        side = on.side;
      } else {
        // On the way from a block to its «+» the pointer may cross what lies
        // between them — a line leaving that side is hit before the block —:
        // the «+» stay while it is within their reach.
        // So does a block still waiting for its rest: the pointer may already
        // be where its «+» will show.
        const hit = this.plusBlock(this.nodeAt(screen)?.id);
        const shown = this.plusTarget() ?? this.plusBlock(this.plusState.pending?.id);
        const block = hit ?? (shown && this.inPlusReach(shown, screen) ? shown : null);
        hovered = block?.id ?? null;
      }
    }
    this.setPlusState(nextPlus(this.plusState, hovered, this.selectedBlockId(), Date.now()), side);
  }

  // The hover's «+» state taken; a rest still running wakes it when due.
  private setPlusState(state: PlusState, side: Side | null): void {
    this.plusState = state;
    if (this.plusTimer) clearTimeout(this.plusTimer);
    this.plusTimer = null;
    const wake = plusWake(state, Date.now());
    if (wake !== null) {
      this.plusTimer = setTimeout(() => {
        this.plusTimer = null;
        const at = this.pointerInside ? this.lastPointer : null;
        if (this.destroyed || this.interaction.kind !== "idle" || !at) return;
        this.updatePlus(at);
        // Now shown, the «+» may already be under the pointer (its hint).
        this.updatePlus(at);
        this.updateCursor(at);
      }, wake + 10);
    }
    const next = state.shown ? { id: state.shown, side } : null;
    if (JSON.stringify(next) !== JSON.stringify(this.plus)) {
      this.plus = next;
      this.render();
    }
  }

  // The pointer left the canvas or a gesture began: no hover «+» (the
  // selected block keeps its own) and no rest running.
  private dropPlusHover(): void {
    if (this.plusTimer) clearTimeout(this.plusTimer);
    this.plusTimer = null;
    this.plusState = NO_PLUS;
    this.plus = null;
  }

  private renderPlus(): void {
    this.plusHint.visible = false;
    const node = this.plusTarget();
    if (!node || this.interaction.kind !== "idle") return;
    const points = this.plusPoints(node);
    const { radius } = plusSize(this.camera.zoom);
    // White rings on a soft shadow; the hovered one stays a ring too (the
    // design's 3.3) — its hint says what it does.
    for (const side of SIDES) {
      const p = points[side];
      if (!p) continue;
      this.overlay
        .circle(p.x, p.y + 2, radius + 1)
        .fill({ color: 0x28211d, alpha: 0.07 })
        .circle(p.x, p.y, radius)
        .fill({ color: 0xffffff })
        .stroke({ width: 1.5, color: this.ring });
      const arm = radius * 0.4;
      this.overlay
        .moveTo(p.x - arm, p.y)
        .lineTo(p.x + arm, p.y)
        .moveTo(p.x, p.y - arm)
        .lineTo(p.x, p.y + arm)
        .stroke({ width: 1.5, color: this.ring, cap: "round" });
    }
    const hovered = this.plus?.id === node.id ? this.plus.side : null;
    const at = hovered ? points[hovered] : undefined;
    if (hovered && at) {
      // Beside the hovered «+», out from the block.
      const { x, y } = plusHintAt(
        at,
        hovered,
        radius,
        this.plusHint.getLocalBounds(),
        this.app.screen,
      );
      this.plusHint.visible = true;
      this.plusHint.position.set(x, y);
    }
  }

  // What a press at the pointer would pick, outlined while hovered (not when
  // already selected; not inside a diagram being edited, which shows its
  // parts' own hover): a node, or its group.
  private updatePointerHover(screen: Point | null): void {
    let next: { id: string; ids: string[] } | null = null;
    const words =
      screen && !this.locked && this.tool === "select" && !this.diagramEditing
        ? this.bundleLabelAt(screen)
        : null;
    const wordsOf = words ? this.bundles.bundles.get(words) : undefined;
    if (wordsOf) {
      // A bundle's own words: the bundle a press picks.
      const ids = wordsOf.members;
      if (!ids.every((id) => this.selectedIds.includes(id))) next = { id: ids[0] as string, ids };
    } else if (screen && !this.locked && this.tool === "select" && !this.diagramEditing) {
      // On a «+», its block (not what lies under the «+»).
      const plus = this.plusAt(screen);
      const node =
        (plus && this.byId.get(plus.id)) ||
        (this.nodeAt(screen) ?? this.labelAt(screen) ?? undefined);
      // A frame only by its name or edge (its inside is the sheet).
      const label = node && this.frameLabelRects.get(node.id);
      const byNameOrEdge =
        node?.type !== "frame" ||
        (label &&
          screen.x >= label.x &&
          screen.x <= label.x + label.width &&
          screen.y >= label.y &&
          screen.y <= label.y + label.height) ||
        onEdge(
          nodeBounds(node),
          screenToWorld(this.camera, screen),
          HIT_TOLERANCE / this.camera.zoom,
        );
      if (node && byNameOrEdge && !this.agentLocked(node.id)) {
        const context = inContext(chainOf(node), this.context) ? this.context : [];
        const ids = unitIds(this.nodes, node, context);
        if (!ids.every((id) => this.selectedIds.includes(id))) next = { id: node.id, ids };
      }
    }
    if (JSON.stringify(next) !== JSON.stringify(this.pointerHover)) {
      this.pointerHover = next;
      this.render();
    }
  }

  // The hover's outline: thin, in the ring colour at 55 % — a line along its
  // path with a faint halo, a group round its members, a diagram round its
  // box with a chip naming it and how to go in (hover.ts diagramHoverChip) —;
  // never in exports (the overlay is the screen's only).
  private renderPointerHover(): void {
    this.hoverChip.visible = false;
    const hover = this.pointerHover;
    if (!hover || this.interaction.kind !== "idle" || this.editingId) return;
    const members = hover.ids
      .map((id) => this.byId.get(id))
      .filter((node): node is StyledNode => node !== undefined);
    if (members.length === 0 || members.every((node) => this.selectedIds.includes(node.id))) return;
    const alpha = 0.55;
    const node = members.length === 1 ? members[0] : undefined;
    if (node?.type === "line") {
      const path = linePath(node).flatMap((p) => {
        const s = worldToScreen(this.camera, p);
        return [s.x, s.y];
      });
      this.overlay
        .poly(path, false)
        .stroke({ width: 7, color: this.ring, alpha: 0.12, join: "round", cap: "round" })
        .poly(path, false)
        .stroke({ width: SELECTION_WIDTH, color: this.ring, alpha, join: "round" });
      return;
    }
    const box = node ? nodeBounds(node) : unionBounds(members.map(nodeBounds));
    if (!box) return;
    const b = this.screenBox(box);
    // A frame keeps to its edge; anything else is outlined a little out
    // from it with softly rounded corners.
    const pad = !node ? MULTI_PAD : node.type === "frame" ? 0 : isDiagramKind(node.type) ? 4 : 3;
    const radius =
      node?.type === "frame"
        ? this.frameOutlineRadius
        : node?.type === "container" && parseContainer(node.container).zone !== "none"
          ? 12
          : 8;
    this.overlay
      .roundRect(b.x - pad, b.y - pad, b.width + 2 * pad, b.height + 2 * pad, radius)
      .stroke({ width: SELECTION_WIDTH, color: this.ring, alpha });
    if (node && isDiagramKind(node.type)) {
      const words = diagramHoverChip(DIAGRAM_INFO[node.type].name);
      if (this.hoverChipText.text !== words) {
        this.hoverChipText.text = words;
        this.hoverChipBg
          .clear()
          .roundRect(0, 0, this.hoverChipText.width + 16, 22, 6)
          .fill({ color: 0xffffff });
      }
      // Over its top-left corner, inside it when there is no room above.
      const above = b.y - pad - 22 - 6;
      this.hoverChip.position.set(Math.round(b.x - pad), Math.round(above >= 4 ? above : b.y + 6));
      this.hoverChip.visible = true;
    }
  }

  // A click on a block's «+»: the same block (form, size, style) beside it on
  // that side — the next free spot —, joined to it by a line, its label
  // being typed straight away.
  private continueFrom(id: string, side: Side): void {
    const node = this.plusBlock(id);
    if (!node || this.locked) return;
    const dir = SIDE_DIRECTION[side];
    const gap = PLUS_GAP;
    let at = {
      x: node.x + dir.x * (node.width + gap),
      y: node.y + dir.y * (node.height + gap),
    };
    const taken = (box: Box) =>
      this.nodes.some(
        (other) =>
          other.type !== "line" &&
          other.type !== "frame" &&
          other.type !== "sticker" &&
          overlaps(nodeBounds(other), box),
      );
    for (let i = 0; i < 8 && taken({ ...at, width: node.width, height: node.height }); i++) {
      at = {
        x: at.x + dir.x * (node.width + gap),
        y: at.y + dir.y * (node.height + gap),
      };
    }
    at = snapPoint(at);
    // It goes into the block's frame (or the nearest one round it) only if it
    // lies in it whole: a frame cuts off what is past its edge, so a block put
    // there would not be seen (only its line).
    const parent =
      ancestors(this.tree, node.id).find((id) => {
        const frame = this.nodes.find((candidate) => candidate.id === id);
        if (frame?.type !== "frame") return false;
        return (
          at.x >= frame.x &&
          at.y >= frame.y &&
          at.x + node.width <= frame.x + frame.width &&
          at.y + node.height <= frame.y + frame.height
        );
      }) ?? null;
    const opposite: Record<Side, Side> = {
      top: "bottom",
      bottom: "top",
      left: "right",
      right: "left",
    };
    const newId = crypto.randomUUID();
    const from = anchorPoint(node, side);
    this.history?.step();
    this.doc.transact(() => {
      addNode(
        this.doc,
        {
          type: node.type,
          ...(node.type === "shape" && node.kind && { kind: node.kind }),
          x: at.x,
          y: at.y,
          width: node.width,
          height: node.height,
          ...(parent && { parent }),
          style: node.style,
          text: "",
        },
        newId,
      );
      addNode(this.doc, {
        type: "line",
        x1: from.x,
        y1: from.y,
        x2: at.x,
        y2: at.y,
        startBinding: { nodeId: node.id, side },
        endBinding: { nodeId: newId, side: opposite[side] },
        style: this.options.defaultStyle,
        text: "",
      });
    });
    this.dropPlusHover();
    this.fresh = newId;
    this.startEditing(newId);
    this.reveal([newId]);
  }

  // Smart guides for blocks being moved: what they line up with among the
  // nodes next to them (the same frame's, and that frame) on screen.
  private guidesFor(originals: readonly CanvasNode[], raw: Point, grid: Point): GuideSnap | null {
    const blocks = originals.filter(
      (node): node is CanvasNode & ShapeNode => node.type !== "line" && node.type !== "sticker",
    );
    const box = unionBounds(blocks.map(nodeBounds));
    const first = blocks[0];
    if (!box || !first) return null;
    const moving = new Set(originals.map((node) => node.id));
    const parent = this.tree.parent.get(first.id) ?? null;
    const view = viewBox(this.camera, this.app.screen.width, this.app.screen.height, 256);
    // Blocks on screen; guides.ts picks the siblings, the holder and the
    // blocks of the containers beside it.
    const candidates = this.nodes.flatMap((node) =>
      node.type !== "line" && node.type !== "sticker" && overlaps(nodeBounds(node), view)
        ? [
            {
              id: node.id,
              box: nodeBounds(node),
              name: layerName(node),
              container: node.type === "container",
            },
          ]
        : [],
    );
    const targets = guideTargets(
      candidates,
      (id) => this.tree.parent.get(id) ?? null,
      moving,
      parent,
    );
    if (targets.length === 0) return null;
    return snapToGuides(box, targets, raw, grid, GUIDE_REACH / this.camera.zoom);
  }

  // Blocks being dragged are lifted off the page by a soft shadow (the
  // design's 3.4); frames, lines and stickers (which have their own) are not.
  private renderLift(): void {
    const moving = this.interaction;
    const next = new Set<string>();
    if (moving.kind === "move" && moving.target !== undefined) {
      for (const node of moving.originals) {
        if (node.type !== "line" && node.type !== "sticker" && node.type !== "frame") {
          next.add(node.id);
        }
      }
    }
    for (const id of this.lifted) {
      if (!next.has(id)) this.shapes.get(id)?.setLifted(null);
    }
    for (const id of next) {
      const node = this.byId.get(id);
      this.shapes.get(id)?.setLifted(node ? nodeBounds(node) : null);
    }
    this.lifted = next;
  }

  // While blocks are dragged: where each started (a dashed ghost in its own
  // border colour, as the design's 3.4 draws it), dashed guides through what
  // they line up with, the neighbour's name, and the even gaps with their size.
  private renderGuides(): void {
    for (const child of this.guideChips.removeChildren()) child.destroy();
    const moving = this.interaction;
    if (moving.kind !== "move" || !moving.guides) return;
    for (const node of moving.originals) {
      if (node.type === "line" || node.type === "sticker") continue;
      const style = this.byId.get(node.id)?.style;
      const tone =
        !style || style.strokeStyle === "none"
          ? GHOST_COLOR
          : resolveColor(style.strokeColor, false);
      this.dashScreenBox(nodeBounds(node), 0, 4, tone);
    }
    const chip = (text: string, at: Point) => {
      const label = new Text({
        text,
        style: new TextStyle({
          fontFamily: FONT_STACKS.mono,
          fontSize: 10,
          fontWeight: "500",
          fill: 0xffffff,
        }),
      });
      label.resolution = window.devicePixelRatio || 1;
      const width = label.width + 10;
      const bg = new Graphics().roundRect(0, 0, width, 16, 4).fill({ color: this.ring });
      const holder = new Container();
      holder.addChild(bg, label);
      label.position.set(5, (16 - label.height) / 2);
      holder.position.set(Math.round(at.x - width / 2), Math.round(at.y - 8));
      this.guideChips.addChild(holder);
    };
    for (const line of moving.guides.lines) {
      const a = worldToScreen(
        this.camera,
        line.axis === "x" ? { x: line.at, y: line.from } : { x: line.from, y: line.at },
      );
      const b = worldToScreen(
        this.camera,
        line.axis === "x" ? { x: line.at, y: line.to } : { x: line.to, y: line.at },
      );
      const pad = 16;
      const from = line.axis === "x" ? { x: a.x, y: a.y - pad } : { x: a.x - pad, y: a.y };
      const to = line.axis === "x" ? { x: b.x, y: b.y + pad } : { x: b.x + pad, y: b.y };
      for (const segment of dashSegments({ points: [from, to], closed: false }, [3, 3])) {
        this.overlay.poly(
          segment.flatMap((p) => [p.x, p.y]),
          false,
        );
      }
      this.overlay.stroke({ width: 1, color: this.ring });
      // The name by the neighbour's end of the line.
      const end = line.near === "from" ? from : to;
      const out = line.near === "from" ? -10 : 10;
      chip(
        line.label,
        line.axis === "x" ? { x: end.x, y: end.y + out } : { x: end.x + out, y: end.y },
      );
    }
    for (const gap of moving.guides.gaps) {
      chip(String(gap.size), worldToScreen(this.camera, gap.at));
    }
  }

  private renderSelection(): void {
    this.overlay.clear();
    this.diagramTag.visible = false;
    this.wrapTag.visible = false;
    const dragging = this.interaction;
    if (dragging.kind === "mindDrag") {
      const node = this.nodes.find((other) => other.id === dragging.id);
      if (node?.type === "mindmap") {
        const layout = this.mindLayout(node);
        const target = mindHit(layout, this.diagramLocal(node, dragging.current));
        const laid = layout.nodes.find((n) => n.node.id === target && target !== dragging.item);
        const moved = Math.hypot(
          dragging.current.x - dragging.start.x,
          dragging.current.y - dragging.start.y,
        );
        if (laid && moved * this.camera.zoom > 6) {
          const box = this.screenBox(toWorldBox(diagramInset(node), laid.box));
          this.overlay
            .roundRect(box.x - 4, box.y - 4, box.width + 8, box.height + 8, 8)
            .stroke({ width: 2, color: this.ring });
        }
        if (moved * this.camera.zoom > 6) {
          const p = worldToScreen(this.camera, dragging.current);
          this.overlay.circle(p.x, p.y, 4).fill(this.ring);
        }
      }
    }
    this.renderSeqEdit();
    this.renderLift();
    this.renderGuides();
    this.renderPointerHover();
    this.renderPlus();
    this.renderAddPort();
    // While moving: the frame the nodes would be dropped into (not the one
    // they are already in — the design's 3.4).
    const dropInto = this.dropHighlight();
    if (dropInto) {
      const frame = this.nodes.find((node) => node.id === dropInto);
      if (frame) {
        const box = nodeBounds(frame);
        const topLeft = worldToScreen(this.camera, { x: box.x, y: box.y });
        this.overlay
          .roundRect(
            topLeft.x - 1,
            topLeft.y - 1,
            box.width * this.camera.zoom + 2,
            box.height * this.camera.zoom + 2,
            this.frameOutlineRadius,
          )
          .fill({ color: this.ring, alpha: 0.04 })
          .stroke({ width: 2, color: this.ring, alignment: 1 });
      }
    }
    // Hovering a group (the sidebar's outline): its box.
    const hoveredGroup =
      this.hoverId && !this.nodes.some((node) => node.id === this.hoverId)
        ? groupMembers(this.nodes, this.hoverId)
        : [];
    if (
      hoveredGroup.length > 0 &&
      !hoveredGroup.every((node) => this.selectedIds.includes(node.id))
    ) {
      const box = unionBounds(hoveredGroup.map(nodeBounds));
      if (box) this.strokeScreenBox(box, MULTI_PAD, 6);
    }
    const hovered = this.hoverId ? this.nodes.find((node) => node.id === this.hoverId) : null;
    if (hovered && !this.selectedIds.includes(hovered.id)) {
      if (hovered.type === "line") {
        const path = linePath(hovered).map((p) => worldToScreen(this.camera, p));
        this.overlay
          .poly(
            path.flatMap((p) => [p.x, p.y]),
            false,
          )
          .stroke({ width: SELECTION_WIDTH, color: this.ring, join: "round" });
      } else {
        this.strokeScreenBox(
          nodeBounds(hovered),
          1,
          hovered.type === "frame" ? this.frameOutlineRadius : 5,
        );
      }
    }
    // A sheet's stamp or legend picked on its own: outlined with its handles
    // and a chip («легенда · авто»), its frame not.
    const sheetPart = this.selectedSheetPart();
    const partBox = this.sheetPartBox();
    if (sheetPart && partBox) {
      this.strokeScreenBox(partBox, 1, 2);
      for (const handle of CORNER_HANDLES) {
        this.drawHandle(worldToScreen(this.camera, boxHandlePoint(partBox, handle)));
      }
      const { frame, part } = sheetPart;
      this.renderGroupChip(null);
      this.renderSizeChip(
        partBox,
        1,
        null,
        sheetPartChip(part, { line: !!frame.stamp?.line, frozen: !!frame.legend?.rows }),
      );
      this.renderConnectTarget();
      this.renderBundleGrip();
      return;
    }
    const nodes = this.selectedNodes();
    const single = nodes.length === 1;
    // A selected group is drawn as one box (its members are not outlined);
    // so is a bundle selected whole (its band, below).
    const group = this.selectedGroupId();
    const whole = this.wholeBundle();
    for (const node of group || whole ? [] : nodes) {
      // A picked port is the selection: a ring round it (screen-sized, so it
      // shows at any zoom), not its block's outline and handles.
      if (this.selectedPort?.nodeId === node.id) {
        const port = this.portOf(node.id, this.selectedPort.portId);
        if (port && node.type !== "line") {
          const p = worldToScreen(this.camera, sidePoint(node, port.side, port.t));
          this.overlay.circle(p.x, p.y, 10).fill({ color: this.ring, alpha: 0.16 });
          this.overlay.circle(p.x, p.y, 6).stroke({ width: 2, color: this.ring });
        }
        continue;
      }
      if (node.id === this.diagramEditing && node.type !== "line") {
        this.renderEditFrame(node.type === "datamodel" ? this.erShown(node) : node);
        continue;
      }
      if (
        node.id === this.editingId &&
        this.textarea instanceof HTMLDivElement &&
        this.smartOpen()
      ) {
        // A block whose type is being chosen stays selected (the design's
        // 3.2: the ring 4px out, its corner handles) and shows where the
        // type's icon will go (a dashed square before its words).
        const b = this.screenBox(nodeBounds(node));
        this.overlay
          .roundRect(b.x - 4, b.y - 4, b.width + 8, b.height + 8, 6)
          .stroke({ width: 1.5, color: this.ring });
        for (const [x, y] of [
          [b.x - 4, b.y - 4],
          [b.x + b.width + 4, b.y - 4],
          [b.x + b.width + 4, b.y + b.height + 4],
          [b.x - 4, b.y + b.height + 4],
        ] as const) {
          this.drawHandle({ x, y });
        }
        const look = smartLook(node);
        const [slot] = look === node ? [] : iconBoxes(look as ShapeNode, 1, SMART_SLOT, "left");
        if (slot) this.dashScreenBox(slot, 0, 4 * this.camera.zoom, 0xa8a09b, 1.5);
        continue;
      }
      if (node.id === this.editingId && this.textarea instanceof HTMLDivElement) {
        // A block being edited: a 2px ring with a soft halo, no handles (a
        // text's a little out: its words reach its box's edges).
        const b = this.screenBox(nodeBounds(node));
        if (node.type === "text") {
          Object.assign(b, {
            x: b.x - TEXT_RING_PAD,
            y: b.y - TEXT_RING_PAD,
            width: b.width + 2 * TEXT_RING_PAD,
            height: b.height + 2 * TEXT_RING_PAD,
          });
        }
        this.overlay
          .roundRect(b.x - 4, b.y - 4, b.width + 8, b.height + 8, 8)
          .stroke({ width: 4, color: this.ring, alpha: 0.16 })
          .roundRect(b.x - 1, b.y - 1, b.width + 2, b.height + 2, 5)
          .stroke({ width: 2, color: this.ring });
        continue;
      }
      if (node.type === "line") {
        const path = roundedPolyline(
          this.bundles.paths.get(node.id) ?? linePath(node),
          node.style.radius,
        ).map((p) => worldToScreen(this.camera, p));
        // The outline stops at the label: its patch is outlined instead.
        const patch = this.shapes.get(node.id)?.labelPatch;
        const screenPatch = patch && this.screenBox(patch);
        const pieces = screenPatch ? subtractBox(path, screenPatch) : [path];
        for (const piece of pieces) {
          this.overlay
            .poly(
              piece.flatMap((p) => [p.x, p.y]),
              false,
            )
            .stroke({ width: single ? 2 : SELECTION_WIDTH, color: this.ring, join: "round" });
        }
        if (screenPatch) {
          this.overlay
            .roundRect(
              screenPatch.x,
              screenPatch.y,
              screenPatch.width,
              screenPatch.height,
              4 * this.camera.zoom,
            )
            .stroke({ width: SELECTION_WIDTH, color: this.ring, alignment: 1 });
        }
        if (single && !this.locked) {
          this.drawLineHandles(node, path);
        }
      } else {
        this.strokeScreenBox(
          nodeBounds(node),
          1,
          node.type === "frame" ? this.frameOutlineRadius : 5,
        );
        // No handles while it is dragged (the design's 3.4).
        if (
          single &&
          this.interaction.kind !== "move" &&
          !laidOutChild(this.nodes, this.tree, node)
        ) {
          for (const handle of handlesOf(node, this.camera.zoom)) {
            this.drawHandle(worldToScreen(this.camera, boxHandlePoint(nodeBounds(node), handle)));
          }
        }
      }
    }
    const shapes = nodes.filter((node) => node.type !== "line");
    // A bundle selected whole (the design's 6.3–6.4): its links as they are,
    // the band where they leave the block outlined with corner handles and a
    // chip naming it under that band.
    const band = whole && bundleBand(whole, this.bundles.paths);
    if (band) {
      const b = this.screenBox(band);
      const x = b.x - BAND_PAD;
      const y = b.y - BAND_PAD;
      const width = b.width + 2 * BAND_PAD;
      const height = b.height + 2 * BAND_PAD;
      this.overlay.roundRect(x, y, width, height, 6).stroke({ width: 1.5, color: this.ring });
      for (const corner of [
        { x, y },
        { x: x + width, y },
        { x, y: y + height },
        { x: x + width, y: y + height },
      ]) {
        this.drawHandle(corner);
      }
    }
    const many = this.multiBox();
    if (many) {
      // Several nodes: a dashed box round them all (solid round a group),
      // with handles that scale them together.
      if (group) {
        this.strokeScreenBox(many, MULTI_PAD, 6);
      } else {
        this.dashScreenBox(many, MULTI_PAD, 6);
      }
      if (!this.locked) {
        for (const handle of BOX_HANDLES) {
          this.drawHandle(this.multiHandlePoint(many, handle));
        }
      }
    }
    this.renderWrapPreview();
    this.renderGroupChip(group && many ? { box: many, name: groupName(this.nodes, group) } : null);
    // While a block's text is edited its hint sits there instead; a diagram
    // being edited has its tag.
    const editingBlock = this.editingId !== null && this.textarea instanceof HTMLDivElement;
    // Blocks dragged with guides show those (the gaps, the names) instead.
    const guiding = this.interaction.kind === "move" && Boolean(this.interaction.guides);
    // A container being drawn has its size; a selected container with a
    // zone says how many lines cross its boundary instead, and a bundle
    // selected whole what it is («Пучок · 10 связей · шина»).
    const drawing = this.interaction;
    const draft =
      drawing.kind === "draw" && drawing.tool === "container" ? this.draftNode(drawing) : null;
    const [only] = nodes;
    const zone =
      single && only?.type === "container" ? zoneName(parseContainer(only.container)) : null;
    if (draft) {
      // Its size alone while it is drawn (the design's 4.1).
      this.renderSizeChip(nodeBounds(draft), 1, null);
    } else {
      this.renderSizeChip(
        editingBlock || this.diagramEditing || guiding || this.selectedPort
          ? null
          : whole
            ? (band ?? whole.extent)
            : (many ??
              (shapes.length === nodes.length && shapes.length > 0
                ? unionBounds(shapes.map(nodeBounds))
                : null)),
        many ? MULTI_PAD : band ? BAND_PAD : 1,
        chipTitle({
          nodes,
          group: group ? groupName(this.nodes, group) : null,
          units:
            many && !group ? selectedUnits(this.nodes, this.selectedIds, this.context).length : 1,
        }),
        whole
          ? bundleChip(whole.members.length, whole.settings.mode)
          : zone && only
            ? zoneChipLabel(zone, this.containers.crossings.get(only.id) ?? 0)
            : single && only
              ? (layoutChipLabel(this.nodes, this.tree, only) ?? undefined)
              : undefined,
      );
    }
    this.renderConnectTarget();
    this.renderBundleGrip();
    const interaction = this.interaction;
    if (interaction.kind === "marquee") {
      const box = marqueeBox(interaction.start, interaction.current);
      const topLeft = worldToScreen(this.camera, { x: box.x, y: box.y });
      const width = box.width * this.camera.zoom;
      const height = box.height * this.camera.zoom;
      // Softly rounded, never more than half its smaller side.
      const radius = Math.min(MARQUEE_RADIUS, width / 2, height / 2);
      this.overlay
        .roundRect(topLeft.x, topLeft.y, width, height, radius)
        .fill({ color: this.ring, alpha: 0.08 });
      // Taking what it touches (⌥/Alt): dashed.
      if (interaction.touch) this.dashScreenBox(box, 0, radius, this.ring, SELECTION_WIDTH);
      else this.overlay.stroke({ width: SELECTION_WIDTH, color: this.ring });
    }
  }

  // The shape a line end would attach to: outlined, with its side anchors
  // (the chosen one filled).
  private renderConnectTarget(): void {
    const target = this.connectTarget;
    const shape = target && this.shapeById(target.nodeId);
    if (!target || !shape) {
      return;
    }
    this.strokeScreenBox(nodeBounds(shape), 2, 5);
    const anchors = anchorPoints(shape);
    for (const side of SIDES) {
      if (side === target.side && target.count) {
        // The side's slots, the one this end would take filled.
        for (let i = 0; i < target.count; i++) {
          const p = worldToScreen(
            this.camera,
            sidePoint(shape, side, portFraction(i, target.count)),
          );
          const chosen = i === target.slot;
          this.overlay
            .circle(p.x, p.y, chosen ? 5 : 3.5)
            .fill({ color: chosen ? this.ring : 0xffffff })
            .stroke({ width: SELECTION_WIDTH, color: this.ring });
        }
        continue;
      }
      const p = worldToScreen(this.camera, anchors[side]);
      const chosen = target.side === side;
      this.overlay
        .circle(p.x, p.y, chosen ? 5 : 3.5)
        .fill({ color: chosen ? this.ring : 0xffffff })
        .stroke({ width: SELECTION_WIDTH, color: this.ring });
    }
  }

  private shapeById(id: string): StyledShape | undefined {
    const node = this.nodes.find((candidate) => candidate.id === id);
    return node && node.type !== "line" ? node : undefined;
  }

  // The shape (and side) a line end at `screen` would attach to: near a side
  // anchor → that side, over the shape → floating. Topmost shape first.
  private connectionAt(screen: Point, exclude?: string): ConnectTarget | null {
    const world = screenToWorld(this.camera, screen);
    const reach = ANCHOR_REACH / this.camera.zoom;
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const node = this.nodes[i] as StyledNode;
      // Stickers and texts take no lines.
      if (
        node.type === "line" ||
        node.type === "sticker" ||
        node.type === "text" ||
        node.type === "steps" ||
        node.type === "callout" ||
        node.id === exclude
      ) {
        continue;
      }
      const box = nodeBounds(node);
      if (
        world.x < box.x - reach ||
        world.x > box.x + box.width + reach ||
        world.y < box.y - reach ||
        world.y > box.y + box.height + reach
      ) {
        continue;
      }
      // On one of its ports: attach to the port.
      const port = node.ports?.find(
        (candidate) =>
          Math.hypot(
            sidePoint(node, candidate.side, candidate.t).x - world.x,
            sidePoint(node, candidate.side, candidate.t).y - world.y,
          ) <= reach,
      );
      if (port) {
        return { nodeId: node.id, side: port.side, port: port.id };
      }
      // Near a side (anywhere along it): attach to that side, at `t`.
      let best: { side: Side; t: number; distance: number } | null = null;
      for (const side of SIDES) {
        const hit = nearestOnSide(node, side, world);
        if (hit.distance <= reach && (!best || hit.distance < best.distance)) {
          best = { side, t: hit.t, distance: hit.distance };
        }
      }
      if (best) {
        return { nodeId: node.id, side: best.side, t: best.t };
      }
      if (hitTest(node, world, HIT_TOLERANCE / this.camera.zoom)) {
        return { nodeId: node.id, side: null };
      }
    }
    return null;
  }

  // For a side target: the slot the end takes among the side's other ends
  // (by the pointer's position along the side), and the orders to write so
  // that the side keeps this arrangement (hand order from now on).
  private placeOnSide(
    target: ConnectTarget,
    lineId: string | null,
    end: LineEnd,
  ): { target: ConnectTarget; others: { lineId: string; end: LineEnd; order: number }[] } {
    if (!target.side || target.t === undefined) {
      return { target, others: [] };
    }
    const list = (portGroups(this.nodes).get(portKey(target.nodeId, target.side)) ?? []).filter(
      (port) => !(port.lineId === lineId && port.end === end),
    );
    const t = target.t;
    const slot = list.filter((_, i) => portFraction(i, list.length) < t).length;
    return {
      target: { ...target, slot, count: list.length + 1 },
      others: list.map((port, i) => ({
        lineId: port.lineId,
        end: port.end,
        order: i < slot ? i : i + 1,
      })),
    };
  }

  // Writes hand orders for a side's other ends (only where they change).
  private writeSideOrders(others: { lineId: string; end: LineEnd; order: number }[]): void {
    for (const { lineId, end, order } of others) {
      const line = this.nodes.find((node) => node.id === lineId);
      const binding =
        line?.type === "line" ? (end === "start" ? line.startBinding : line.endBinding) : null;
      if (binding && binding.order !== order) {
        updateNode(this.doc, lineId, {
          [end === "start" ? "startBinding" : "endBinding"]: { ...binding, order },
        });
      }
    }
  }

  // The binding stored for a target (its slot becomes the end's order).
  private bindingFor(target: ConnectTarget | null): Binding | null {
    if (!target) {
      return null;
    }
    const binding: Binding = {
      nodeId: target.nodeId,
      side: target.side,
      ...(target.port && { port: target.port }),
    };
    return target.slot !== undefined ? { ...binding, order: target.slot } : binding;
  }

  // Where a line end attached by `binding` sits for now (stored as fallback).
  private bindingPoint(binding: ConnectTarget | null, fallback: Point): Point {
    const shape = binding && this.shapeById(binding.nodeId);
    if (!shape || !binding?.side) {
      return fallback;
    }
    const port = binding.port && shape.ports?.find((candidate) => candidate.id === binding.port);
    if (port) {
      return sidePoint(shape, port.side, port.t);
    }
    return binding.slot !== undefined && binding.count
      ? sidePoint(shape, binding.side, portFraction(binding.slot, binding.count))
      : anchorPoint(shape, binding.side);
  }

  private screenBox(box: Box): Box {
    const topLeft = worldToScreen(this.camera, { x: box.x, y: box.y });
    return {
      x: topLeft.x,
      y: topLeft.y,
      width: box.width * this.camera.zoom,
      height: box.height * this.camera.zoom,
    };
  }

  // A world box outlined on screen, optionally grown by `pad` screen px and
  // with rounded corners.
  private strokeScreenBox(box: Box, pad = 0, radius = 0): void {
    const topLeft = worldToScreen(this.camera, { x: box.x, y: box.y });
    this.overlay
      .roundRect(
        topLeft.x - pad,
        topLeft.y - pad,
        box.width * this.camera.zoom + 2 * pad,
        box.height * this.camera.zoom + 2 * pad,
        radius,
      )
      .stroke({ width: SELECTION_WIDTH, color: this.ring });
  }

  // The agent's edits: green dashes round what they added or changed (a
  // line's label when it has one and only changed, else the line).
  private renderAgentMarks(): void {
    if (this.marks.size === 0) return;
    const onScreen = viewBox(this.camera, this.app.screen.width, this.app.screen.height, 64);
    const color = AGENT_MARK_COLOR;
    for (const node of this.nodes) {
      const mark = this.marks.get(node.id);
      if (!mark || !overlaps(drawExtent(node), onScreen)) continue;
      // The agent's new frame: a solid outline with a faint halo (its tag is
      // drawn with the frame names).
      if (this.marks.isNewFrame(node.id)) {
        const b = this.screenBox(nodeBounds(node));
        const pad = AGENT_FRAME_PAD;
        this.overlay
          .roundRect(b.x - pad - 3, b.y - pad - 3, b.width + 2 * pad + 6, b.height + 2 * pad + 6, 7)
          .stroke({ width: 4, color, alpha: 0.12 });
        this.overlay
          .roundRect(b.x - pad, b.y - pad, b.width + 2 * pad, b.height + 2 * pad, 4)
          .stroke({ width: 2, color });
        continue;
      }
      // What lies on it is outlined with it.
      if (ancestors(this.tree, node.id).some((id) => this.marks.isNewFrame(id))) continue;
      if (node.type !== "line") {
        this.dashScreenBox(nodeBounds(node), 4, 6, color, 1.5);
        continue;
      }
      const path = linePath(node);
      if (mark === "changed" && node.text.trim()) {
        const patch =
          this.shapes.get(node.id)?.labelPatch ?? lineLabelBox(path, node.labelT, node.labelOffset);
        this.dashScreenBox(patch, 3, 5, color, 1.5);
        continue;
      }
      const screen = path.map((p) => worldToScreen(this.camera, p));
      for (const dash of dashSegments({ points: screen, closed: false }, [6, 4])) {
        this.overlay.poly(
          dash.flatMap((p) => [p.x, p.y]),
          false,
        );
      }
      this.overlay.stroke({ width: 2.5, color, alpha: 0.85, cap: "round" });
    }
  }

  // A world box outlined on screen with 1px dashes, grown by `pad` screen px.
  private dashScreenBox(box: Box, pad: number, radius: number, color = this.ring, width = 1): void {
    const b = this.screenBox(box);
    const corners = [
      { x: b.x - pad, y: b.y - pad },
      { x: b.x + b.width + pad, y: b.y - pad },
      { x: b.x + b.width + pad, y: b.y + b.height + pad },
      { x: b.x - pad, y: b.y + b.height + pad },
    ];
    const outline = { points: roundedPolygon(corners, radius), closed: true };
    for (const dash of dashSegments(outline, [4, 3])) {
      this.overlay.poly(
        dash.flatMap((p) => [p.x, p.y]),
        false,
      );
    }
    this.overlay.stroke({ width, color });
  }

  // The selected group's name on a ring chip above the top-left of its box,
  // after a dashed-square group sign.
  private renderGroupChip(at: { box: Box; name: string } | null): void {
    this.groupChip.visible = at !== null;
    if (!at) {
      return;
    }
    const text = this.groupChipText;
    const name = at.name.length > 60 ? `${at.name.slice(0, 59)}…` : at.name;
    if (text.text !== name) text.text = name;
    text.resolution = window.devicePixelRatio || 1;
    const height = 18;
    const icon = 11;
    const width = 6 + icon + 4 + text.width + 6;
    const bg = this.groupChipBg.clear();
    bg.roundRect(0, 0, width, height, 4).fill({ color: this.ring });
    // The sign: a small dashed square.
    const sign = { x: 6 + 1, y: (height - icon) / 2 + 1, size: icon - 2 };
    const outline = {
      points: roundedPolygon(
        [
          { x: sign.x, y: sign.y },
          { x: sign.x + sign.size, y: sign.y },
          { x: sign.x + sign.size, y: sign.y + sign.size },
          { x: sign.x, y: sign.y + sign.size },
        ],
        1,
      ),
      closed: true,
    };
    for (const dash of dashSegments(outline, [2, 1.6])) {
      bg.poly(
        dash.flatMap((p) => [p.x, p.y]),
        false,
      );
    }
    bg.stroke({ width: 1.2, color: 0xffffff });
    text.position.set(6 + icon + 4, (height - text.height) / 2);
    const corner = this.screenBox(at.box);
    this.groupChip.position.set(
      Math.round(corner.x - MULTI_PAD),
      Math.round(corner.y - MULTI_PAD - 2 - height),
    );
  }

  // A handle of the box round several nodes, on screen (on the dashed box).
  private multiHandlePoint(box: Box, handle: BoxHandle): Point {
    const p = worldToScreen(this.camera, boxHandlePoint(box, handle));
    const sx = handle.includes("w") ? -1 : handle.includes("e") ? 1 : 0;
    const sy = handle.includes("n") ? -1 : handle.includes("s") ? 1 : 0;
    return { x: p.x + sx * MULTI_PAD, y: p.y + sy * MULTI_PAD };
  }

  // «Тип · W × H» (world px) centred under the selected shapes; hidden for
  // lines. `title`: what is selected (selection-chip.ts). The canvas host
  // describes it too (the chip is drawn, not in the page).
  // `text`: what the chip says instead of «Тип · W × H» (a bundle's
  // «Пучок · 10 связей · шина», a zone's crossings).
  private renderSizeChip(box: Box | null, pad: number, title: string | null, text?: string): void {
    this.sizeChip.visible = box !== null;
    if (!box) {
      this.host.removeAttribute("aria-description");
      return;
    }
    const label = text ?? sizeChipLabel(title, box);
    if (this.sizeChipText.text !== label) {
      this.sizeChipText.text = label;
    }
    if (this.host.getAttribute("aria-description") !== label) {
      this.host.setAttribute("aria-description", label);
    }
    this.sizeChipText.resolution = window.devicePixelRatio || 1;
    const width = this.sizeChipText.width + 10;
    const height = 16;
    this.sizeChipBg.clear().roundRect(0, 0, width, height, 4).fill({ color: this.ring });
    this.sizeChipText.position.set(5, (height - this.sizeChipText.height) / 2);
    const bottom = worldToScreen(this.camera, {
      x: box.x + box.width / 2,
      y: box.y + box.height,
    });
    this.sizeChip.position.set(
      Math.round(bottom.x - width / 2),
      Math.round(bottom.y + pad + SIZE_CHIP_GAP),
    );
  }

  // Ends (squares: filled when attached to a shape), bends (circles) and
  // capsules on the segments that can be pulled (a new bend, or a middle run
  // of an orthogonal line moved across).
  private drawLineHandles(line: StyledLine, path: Point[]): void {
    if (this.bundles.owners.has(line.id)) {
      this.drawEndHandle(path[0] as Point, Boolean(line.startBinding));
      this.drawEndHandle(path.at(-1) as Point, Boolean(line.endBinding));
      return;
    }
    if (line.style.routing === "orthogonal") {
      for (const run of this.movableRuns(line)) {
        this.drawCapsule(
          worldToScreen(this.camera, run.mid),
          run.axis === "x" ? { x: 0, y: 1 } : { x: 1, y: 0 },
        );
      }
    } else {
      // A curve's handles are on its ends and bends, not on its samples.
      const control = controlPath(line).map((p) => worldToScreen(this.camera, p));
      segmentMidpoints(line).forEach((mid, i) => {
        const a = control[i] as Point;
        const b = control[i + 1] as Point;
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length >= MIN_SEGMENT_FOR_MIDPOINT && !this.underLabel(line.id, mid)) {
          this.drawCapsule(worldToScreen(this.camera, mid), {
            x: (b.x - a.x) / length,
            y: (b.y - a.y) / length,
          });
        }
      });
      for (const p of control.slice(1, -1)) {
        this.overlay
          .circle(p.x, p.y, BEND_RADIUS)
          .fill({ color: 0xffffff })
          .stroke({ width: SELECTION_WIDTH, color: this.ring });
      }
    }
    this.drawEndHandle(path[0] as Point, Boolean(line.startBinding));
    this.drawEndHandle(path.at(-1) as Point, Boolean(line.endBinding));
  }

  // A 14×6 pill along `direction` (a unit vector): a ring-coloured stroke
  // with a white core.
  private drawCapsule(p: Point, direction: Point): void {
    const half = 4;
    const from = { x: p.x - direction.x * half, y: p.y - direction.y * half };
    const to = { x: p.x + direction.x * half, y: p.y + direction.y * half };
    this.overlay
      .moveTo(from.x, from.y)
      .lineTo(to.x, to.y)
      .stroke({ width: 6, color: this.ring, cap: "round" })
      .moveTo(from.x, from.y)
      .lineTo(to.x, to.y)
      .stroke({ width: 3, color: 0xffffff, cap: "round" });
  }

  // A line end: attached ends are filled with the ring colour (with a white
  // inner border), free ends are white.
  private drawEndHandle(p: Point, attached: boolean): void {
    const size = END_HANDLE_SIZE;
    if (attached) {
      this.overlay
        .roundRect(p.x - size / 2 - 1, p.y - size / 2 - 1, size + 2, size + 2, 3)
        .fill({ color: this.ring })
        .roundRect(p.x - size / 2, p.y - size / 2, size, size, 2)
        .fill({ color: 0xffffff })
        .roundRect(p.x - size / 2 + 1.5, p.y - size / 2 + 1.5, size - 3, size - 3, 1)
        .fill({ color: this.ring });
      return;
    }
    this.overlay
      .roundRect(p.x - size / 2, p.y - size / 2, size, size, 2)
      .fill({ color: 0xffffff })
      .stroke({ width: SELECTION_WIDTH, color: this.ring });
  }

  // The middle runs of an orthogonal line (not the ones leaving its ends),
  // long enough on screen and not under the label: they get a handle.
  private movableRuns(line: StyledLine): { mid: Point; axis: "x" | "y" }[] {
    const path = linePath(line);
    const runs: { mid: Point; axis: "x" | "y" }[] = [];
    for (let i = 1; i + 2 < path.length; i++) {
      const a = path[i] as Point;
      const b = path[i + 1] as Point;
      const vertical = a.x === b.x;
      if (!vertical && a.y !== b.y) continue;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (
        Math.hypot(b.x - a.x, b.y - a.y) * this.camera.zoom >= MIN_SEGMENT_FOR_MIDPOINT &&
        !this.underLabel(line.id, mid)
      ) {
        runs.push({ mid, axis: vertical ? "x" : "y" });
      }
    }
    return runs;
  }

  // The handle of a middle run of the single selected orthogonal line under
  // `screen`.
  private runAt(screen: Point): { line: StyledLine; axis: "x" | "y" } | null {
    const line = this.selectedNode();
    if (line?.type !== "line" || this.locked || line.style.routing !== "orthogonal") {
      return null;
    }
    for (const run of this.movableRuns(line)) {
      const p = worldToScreen(this.camera, run.mid);
      if (Math.hypot(p.x - screen.x, p.y - screen.y) <= HANDLE_SIZE) {
        return { line, axis: run.axis };
      }
    }
    return null;
  }

  // The bend (or segment midpoint) of the single selected line under `screen`.
  private bendAt(screen: Point): { line: LineNode; index: number; insert: boolean } | null {
    const line = this.selectedNode();
    if (line?.type !== "line" || this.locked || line.style.routing === "orthogonal") {
      return null;
    }
    const near = (world: Point, reach: number) => {
      const p = worldToScreen(this.camera, world);
      return Math.hypot(p.x - screen.x, p.y - screen.y) <= reach;
    };
    const bend = (line.points ?? []).findIndex((p) => near(p, HANDLE_SIZE));
    if (bend !== -1) {
      return { line, index: bend, insert: false };
    }
    const path = controlPath(line).map((p) => worldToScreen(this.camera, p));
    const segment = segmentMidpoints(line).findIndex((mid, i) => {
      const a = path[i] as Point;
      const b = path[i + 1] as Point;
      return (
        Math.hypot(b.x - a.x, b.y - a.y) >= MIN_SEGMENT_FOR_MIDPOINT &&
        near(mid, HANDLE_SIZE) &&
        !this.underLabel(line.id, mid)
      );
    });
    return segment === -1 ? null : { line, index: segment, insert: true };
  }

  private drawHandle(p: Point): void {
    const half = HANDLE_SIZE / 2;
    this.overlay
      .roundRect(p.x - half, p.y - half, HANDLE_SIZE, HANDLE_SIZE, 2)
      .fill({ color: 0xffffff })
      .stroke({ width: SELECTION_WIDTH, color: this.ring });
  }

  // --- helpers ---

  // Selected nodes in z-order (bottom first).
  private selectedNodes(): StyledNode[] {
    const ids = new Set(this.selectedIds);
    return this.nodes.filter((node) => ids.has(node.id));
  }

  // The selected node when exactly one is selected (it gets handles).
  private selectedNode(): StyledNode | undefined {
    const nodes = this.selectedNodes();
    return nodes.length === 1 ? nodes[0] : undefined;
  }

  private draftNode(draw: Extract<Interaction, { kind: "draw" }>): StyledNode {
    const style = this.options.defaultStyle;
    if (draw.tool === "line") {
      const ends = lineFromDrag(draw.start, draw.current, {
        constrain: this.shiftDown,
        grid: this.grid,
      });
      const start = this.bindingPoint(draw.startBinding, { x: ends.x1, y: ends.y1 });
      const end = this.bindingPoint(draw.endBinding, { x: ends.x2, y: ends.y2 });
      return {
        id: "draft",
        type: "line",
        x1: start.x,
        y1: start.y,
        x2: end.x,
        y2: end.y,
        startBinding: this.bindingFor(draw.startBinding),
        endBinding: this.bindingFor(draw.endBinding),
        style,
        text: "",
      };
    }
    if (draw.tool === "container") {
      const box = boxFromDrag(draw.start, draw.current, {
        square: this.shiftDown,
        grid: this.grid,
      });
      // Dashed while it is drawn (its own border once it is).
      return {
        id: "draft",
        type: "container",
        ...box,
        width: Math.max(160, box.width),
        height: Math.max(112, box.height),
        container: { ...this.newContainer.settings, border: "dashed" },
        style: this.options.defaultStyle,
        text: zoneName(this.newContainer.settings) ?? "Контейнер",
      };
    }
    if (draw.tool === "frame") {
      return {
        id: "draft",
        type: "frame",
        ...boxFromDrag(draw.start, draw.current, { square: this.shiftDown, grid: this.grid }),
        style: FRAME_STYLE,
        text: newFrameName(this.nodes.filter((node) => node.type === "frame").length),
      };
    }
    if (draw.tool === "sticker") {
      return this.draftSticker(draw.start);
    }
    if (draw.tool === "text") {
      // A click: an auto-width text from the point; a drag: a fixed width
      // (its height follows the words once they are typed).
      const a = snapPoint(draw.start, this.grid);
      const b = snapPoint(draw.current, this.grid);
      const style = { ...this.options.defaultStyle, ...TEXT_DEFAULTS, ...TEXT_LOOK };
      const line = Math.ceil(style.fontSize * style.lineHeight);
      if (a.x === b.x) {
        return {
          id: "draft",
          type: "text",
          ...a,
          width: style.fontSize,
          height: line,
          autoWidth: true,
          style,
          text: "",
        };
      }
      const box = boxFromDrag(draw.start, draw.current, { grid: this.grid });
      return {
        id: "draft",
        type: "text",
        ...box,
        width: Math.max(GRID * 2, box.width),
        height: Math.max(line, box.height),
        style,
        text: "",
      };
    }
    if (draw.tool === "shape") {
      // A click puts the shape at its usual size; a drag draws its box. A
      // flowchart's step comes in its kind's tone.
      const a = snapPoint(draw.start, this.grid);
      const b = snapPoint(draw.current, this.grid);
      const flow = isFlowKind(this.shapeKind) ? this.shapeKind : null;
      const [width, height] = flow ? FLOW_INFO[flow].size : shapeInfo(this.shapeKind).size;
      const box =
        a.x === b.x && a.y === b.y
          ? { x: a.x, y: a.y, width, height }
          : boxFromDrag(draw.start, draw.current, { square: this.shiftDown, grid: this.grid });
      return {
        id: "draft",
        type: "shape",
        kind: this.shapeKind,
        ...box,
        style: flow ? { ...style, ...flowStyle(flow) } : style,
        text: "",
      };
    }
    return {
      id: "draft",
      type: draw.tool,
      ...boxFromDrag(draw.start, draw.current, { square: this.shiftDown, grid: this.grid }),
      style,
      text: "",
    };
  }

  private localPoint(event: MouseEvent): Point {
    const rect = this.app.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  // The box round the selection when several nodes are selected.
  // (None round a bundle selected whole: its links are not scaled; none round
  // lines alone either — they are outlined themselves, the design's 5.9.)
  private multiBox(): Box | null {
    const nodes = this.selectedNodes();
    const group = this.selectedGroupId() !== null;
    return (group || (nodes.length > 1 && nodes.some((node) => node.type !== "line"))) &&
      !this.wholeBundle()
      ? unionBounds(nodes.map(nodeBounds))
      : null;
  }

  private selectedGroupId(): string | null {
    return selectedGroup(this.nodes, this.selectedIds, this.context);
  }

  private handleAt(screen: Point): Handle | null {
    const near = (p: Point) =>
      Math.abs(p.x - screen.x) <= HANDLE_SIZE && Math.abs(p.y - screen.y) <= HANDLE_SIZE;
    const many = this.multiBox();
    if (many && !this.locked) {
      return BOX_HANDLES.find((handle) => near(this.multiHandlePoint(many, handle))) ?? null;
    }
    const node = this.selectedNode();
    // A diagram being edited is not scaled (its corners belong to its items),
    // a row or a tile is sized by its container's layout; a sheet's picked
    // stamp or legend keeps its frame's handles off, and a picked port hides
    // its block's handles: none to press either.
    if (
      !node ||
      this.locked ||
      this.selectedPort ||
      this.selectedSheetPart() ||
      node.id === this.diagramEditing ||
      laidOutChild(this.nodes, this.tree, node)
    ) {
      return null;
    }
    if (node.type === "line") {
      const path = this.bundles.paths.get(node.id);
      if (near(worldToScreen(this.camera, path?.[0] ?? { x: node.x1, y: node.y1 }))) return "start";
      if (near(worldToScreen(this.camera, path?.at(-1) ?? { x: node.x2, y: node.y2 })))
        return "end";
      return null;
    }
    const bounds = nodeBounds(node);
    return (
      handlesOf(node, this.camera.zoom).find((handle) =>
        near(worldToScreen(this.camera, boxHandlePoint(bounds, handle))),
      ) ?? null
    );
  }

  // Whether a world point lies under a line's label (its midpoint handles
  // there are hidden: the label takes the pointer).
  private underLabel(lineId: string, world: Point): boolean {
    const rect = this.shapes.get(lineId)?.labelRect;
    return (
      !!rect &&
      world.x >= rect.x &&
      world.x <= rect.x + rect.width &&
      world.y >= rect.y &&
      world.y <= rect.y + rect.height
    );
  }

  // The block whose bundle's own words are under `screen` (as last drawn:
  // NodeView.bundleLabelRect), if any.
  private bundleLabelAt(screen: Point): string | null {
    const world = screenToWorld(this.camera, screen);
    const pad = 3 / this.camera.zoom;
    for (const [block, bundle] of this.bundles.bundles) {
      const rect = bundle.label?.text ? this.shapes.get(block)?.bundleLabelRect : null;
      if (
        rect &&
        world.x >= rect.x - pad &&
        world.x <= rect.x + rect.width + pad &&
        world.y >= rect.y - pad &&
        world.y <= rect.y + rect.height + pad
      ) {
        return block;
      }
    }
    return null;
  }

  // The line whose label is under `screen` (topmost first).
  private labelAt(screen: Point): StyledLine | undefined {
    const world = screenToWorld(this.camera, screen);
    const pad = 3 / this.camera.zoom;
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const node = this.nodes[i] as StyledNode;
      const rect = node.type === "line" ? this.shapes.get(node.id)?.labelRect : null;
      if (
        node.type === "line" &&
        rect &&
        world.x >= rect.x - pad &&
        world.x <= rect.x + rect.width + pad &&
        world.y >= rect.y - pad &&
        world.y <= rect.y + rect.height + pad
      ) {
        return node;
      }
    }
    return undefined;
  }

  // The node under `screen`: a top-level frame by its name; otherwise the
  // topmost node drawn there that its clipping frames let through. A top-level
  // frame with content is picked only by its edge (inside, a drag selects with
  // a marquee, as in Figma); other frames anywhere inside.
  private nodeAt(screen: Point): StyledNode | undefined {
    for (const [id, rect] of this.frameLabelRects) {
      if (
        screen.x >= rect.x &&
        screen.x <= rect.x + rect.width &&
        screen.y >= rect.y &&
        screen.y <= rect.y + rect.height
      ) {
        return this.nodes.find((node) => node.id === id);
      }
    }
    const world = screenToWorld(this.camera, screen);
    const tolerance = HIT_TOLERANCE / this.camera.zoom;
    // A sheet's stamp and legend are drawn over its content and are part of
    // it: pressed, they pick the sheet (only stickers lie above them).
    const sheet = this.sheetDecorAt(world)?.node ?? null;
    // A lane's header column picks the lane over what holds it (a press
    // inside the lane reaches what it holds; container.ts rowHeaderAt).
    const lane = rowHeaderAt(this.nodes, this.tree, world);
    const laneVisible = lane && visibleAt(this.byId, this.tree, lane.id, world) ? lane : null;
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const node = this.nodes[i] as StyledNode;
      if (!hitTest(node, world, tolerance) || !visibleAt(this.byId, this.tree, node.id, world)) {
        continue;
      }
      if (sheet && node.type !== "sticker") return sheet;
      if (
        laneVisible &&
        (node.type === "frame" ||
          node.id === laneVisible.id ||
          ancestors(this.tree, laneVisible.id).includes(node.id))
      ) {
        return laneVisible;
      }
      if (
        node.type === "frame" &&
        !this.tree.parent.has(node.id) &&
        this.tree.children.has(node.id) &&
        !onEdge(nodeBounds(node), world, tolerance)
      ) {
        continue;
      }
      return node;
    }
    return sheet ?? laneVisible ?? undefined;
  }

  // The frame whose stamp or legend is drawn at a world point (topmost
  // first), where its clipping frames let it show, and which of the two.
  private sheetDecorAt(world: Point): { node: StyledNode; part: SheetPart } | null {
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const node = this.nodes[i] as StyledNode;
      const parts = node.type === "frame" ? this.shapes.get(node.id)?.sheetParts : undefined;
      if (!parts || !visibleAt(this.byId, this.tree, node.id, world)) continue;
      for (const part of ["stamp", "legend"] as const) {
        const box = parts[part];
        if (
          box &&
          world.x >= box.x &&
          world.x <= box.x + box.width &&
          world.y >= box.y &&
          world.y <= box.y + box.height
        ) {
          return { node, part };
        }
      }
    }
    return null;
  }

  // The stamp or legend a press picks on its own: it is on top there (only
  // stickers lie above), and the frame's own (a legend repeated from another
  // sheet picks the sheet).
  private sheetPartAt(screen: Point): { frame: string; part: SheetPart } | null {
    const found = this.sheetDecorAt(screenToWorld(this.camera, screen));
    const node = found?.node;
    if (
      !found ||
      node?.type !== "frame" ||
      this.nodeAt(screen)?.id !== node.id ||
      !node[found.part]
    ) {
      return null;
    }
    return { frame: found.node.id, part: found.part };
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
    // The text tool shows where words will go (as in Figma).
    if (this.tool === "text") return "text";
    if (interaction.kind === "draw" || this.tool !== "select") return "crosshair";
    if (interaction.kind === "move" || interaction.kind === "bundle") return "move";
    if (interaction.kind === "marquee") return "default";
    if (
      interaction.kind === "bend" ||
      interaction.kind === "label" ||
      interaction.kind === "bundleLabel"
    )
      return "move";
    if (interaction.kind === "channel")
      return interaction.axis === "x" ? "col-resize" : "row-resize";
    if (interaction.kind === "resize" || interaction.kind === "diagramBox")
      return handleCursor(interaction.handle);
    if (interaction.kind === "row") return "row-resize";
    if (interaction.kind === "seqHead" || interaction.kind === "seqItem")
      return interaction.moved ? "grabbing" : "grab";
    if (screen && !this.locked && this.diagramEditing && interaction.kind === "idle") {
      const cursor = this.seqCursor(screen);
      if (cursor) return cursor;
    }
    if (!screen || this.locked || this.diagramEditing) return "default";
    const world = screenToWorld(this.camera, screen);
    if (this.rowEdge(world)) return "row-resize";
    const handle = this.handleAt(screen);
    if (handle) return handleCursor(handle);
    // What a click does something to: a «+», a port, a spot for a new one.
    if (this.plusAt(screen) || this.portAt(world) || this.addPortAt(screen)) return "pointer";
    const run = this.runAt(screen);
    if (run) return run.axis === "x" ? "col-resize" : "row-resize";
    if (this.bendAt(screen) || this.labelAt(screen) || this.bundleLabelAt(screen)) return "move";
    return this.nodeAt(screen) ? "move" : "default";
  }

  private cancelInteraction(): void {
    this.interaction = { kind: "idle" };
    this.bundleDrag = null;
    this.preview.root.visible = false;
    this.requestFrame();
  }

  // --- input ---

  private readonly onPointerDown = (event: PointerEvent): void => {
    // A press something else claimed (the sidebar's resize handle reaches a
    // few pixels over the canvas) starts nothing here.
    // A line following the pointer from a block («Связь»): this click ends it.
    if (this.interaction.kind === "draw" && this.interaction.pointerId === RUBBER_BAND) {
      this.interaction.pointerId = event.pointerId;
      this.onPointerUp(new PointerEvent("pointerup", event));
      return;
    }
    if (event.button === 2 || event.defaultPrevented || this.interaction.kind !== "idle") {
      return;
    }
    const screen = this.localPoint(event);
    const world = screenToWorld(this.camera, screen);
    this.shiftDown = event.shiftKey;
    this.app.canvas.setPointerCapture(event.pointerId);
    this.clearAgentMarks();
    this.selectedPort = null;
    const sheetPart =
      !this.locked &&
      this.tool === "select" &&
      !this.spaceDown &&
      !event.shiftKey &&
      event.button === 0
        ? this.sheetPartAt(screen)
        : null;
    this.sheetPart = null;
    const rowEdge = this.tool === "select" && !this.spaceDown ? this.rowEdge(world) : null;
    // Inside the diagram being edited: an item or a head picks it, a press on
    // a lifeline pulls a new message, a map's node is picked and dragged to
    // another parent; a press outside its frame leaves it (and does nothing
    // else: the diagram stays selected).
    const edited = this.tool === "select" && !this.spaceDown ? this.editedDiagram() : null;
    const seq = edited ? this.seqAt(world, edited) : null;
    const mind = edited ? this.mindAt(world, edited) : null;
    if (this.mindEditing) this.finishMindEdit(this.mindEditing.text);
    if (this.seqLabel) this.finishSeqLabel(this.seqLabel.text);
    // The picked map node's «+» (they may lie past the edit frame).
    const plus = edited && event.button === 0 ? this.mindPlusAt(world, edited) : null;

    const wantsPan = event.button === 1 || this.spaceDown;
    if (wantsPan) {
      this.interaction = {
        kind: "pan",
        pointerId: event.pointerId,
        start: screen,
        camera: this.camera,
      };
    } else if (plus) {
      // No mousedown after it: its focus change would end the new node's
      // field (and drop the empty node) as soon as it opens.
      event.preventDefault();
      this.app.canvas.releasePointerCapture(event.pointerId);
      if (plus === "child") this.addMindChild();
      else this.addMindSibling();
    } else if (edited) {
      const inside = inEditFrame(this.screenBox(nodeBounds(edited)), screen);
      const action = pressAction(inside, seq !== null || mind !== null);
      if (action === "exit") {
        this.app.canvas.releasePointerCapture(event.pointerId);
        this.exitDiagram();
        return;
      }
      if (edited.type === "datamodel") {
        const hit = erHit(
          edited.er ?? parseEr(null),
          edited,
          this.diagramLocal(edited, world),
          erDrawnColumn(this.selectedEr),
        );
        if (!this.finishErLink(hit)) this.selectedEr = hit;
        this.erEdit = null;
        this.app.canvas.releasePointerCapture(event.pointerId);
        this.render();
        this.emit();
        return;
      }
      if (this.seqPress(edited, world, screen, event, seq)) return;
      if (mind) {
        this.selectedMind = { nodeId: edited.id, item: mind };
        this.interaction = {
          kind: "mindDrag",
          pointerId: event.pointerId,
          id: edited.id,
          item: mind,
          start: world,
          current: world,
        };
      } else if (seq && "lifeline" in seq) {
        this.selectedSeq = null;
        this.interaction = {
          kind: "seqMessage",
          pointerId: event.pointerId,
          id: edited.id,
          from: seq.lifeline,
          start: world,
          current: world,
        };
      } else {
        // An item picked, or nothing (an empty spot inside the diagram).
        this.selectedSeq = seq && "pick" in seq ? { nodeId: edited.id, ...seq.pick } : null;
        this.selectedMind = null;
        this.app.canvas.releasePointerCapture(event.pointerId);
        this.render();
        this.emit();
        return;
      }
      this.render();
      this.emit();
    } else if ((event.metaKey || event.ctrlKey) && this.sheetLinkAt(world)) {
      // ⌘/Ctrl+click on a link to another sheet opens it.
      const link = this.sheetLinkAt(world) as SheetLink;
      this.app.canvas.releasePointerCapture(event.pointerId);
      this.openSheet(link);
      return;
    } else if ((event.metaKey || event.ctrlKey) && this.linkAt(world)) {
      // ⌘/Ctrl+click on a link in a block's text opens it (viewers too).
      window.open(this.linkAt(world) as string, "_blank", "noopener,noreferrer");
      this.app.canvas.releasePointerCapture(event.pointerId);
      return;
    } else if (rowEdge && event.button === 0) {
      // A selected «Ряды» container's (or row's) row edge: pull it.
      this.interaction = {
        kind: "row",
        pointerId: event.pointerId,
        rows: rowEdge.rows.id,
        row: rowEdge.row.id,
      };
    } else if (!this.locked && this.tool === "select" && this.portAt(world)) {
      // A press on a block's port selects it (the panel shows «Порт»).
      const hit = this.portAt(world) as { nodeId: string; portId: string };
      this.selectedIds = [hit.nodeId];
      this.selectedPort = hit;
      this.app.canvas.releasePointerCapture(event.pointerId);
      this.render();
      this.emit();
      return;
    } else if (!this.locked && this.tool === "select" && this.addPortAt(screen)) {
      const spot = this.addPortAt(screen) as { nodeId: string; side: Side; t: number };
      this.app.canvas.releasePointerCapture(event.pointerId);
      this.addPort(spot.nodeId, spot.side, spot.t);
      return;
    } else if (sheetPart) {
      // A press on a sheet's stamp or legend picks it on its own (its frame
      // selected, the panel the part's); it stays in its corner — no drag.
      this.context = [];
      this.selectedIds = [sheetPart.frame];
      this.sheetPart = sheetPart;
      this.app.canvas.releasePointerCapture(event.pointerId);
      this.render();
      this.emit();
      return;
    } else if (!this.locked && this.tool === "select" && this.plusAt(screen)) {
      const plus = this.plusAt(screen) as { id: string; side: Side };
      this.interaction = { kind: "plus", pointerId: event.pointerId, ...plus, start: screen };
      return;
    } else if (!this.locked && this.tool === "select" && this.toggleTaskAt(world)) {
      // A click on a task's box in a sticker ticks it.
      this.app.canvas.releasePointerCapture(event.pointerId);
      return;
    } else if (this.locked) {
      // Viewers can only look around: dragging pans.
      this.interaction = {
        kind: "pan",
        pointerId: event.pointerId,
        start: screen,
        camera: this.camera,
      };
    } else if (this.tool !== "select") {
      const startTarget = this.tool === "line" ? this.connectionAt(screen) : null;
      const startBinding = startTarget && this.placeOnSide(startTarget, null, "start").target;
      this.connectTarget = startBinding;
      this.interaction = {
        kind: "draw",
        pointerId: event.pointerId,
        tool: this.tool,
        start: world,
        current: world,
        startBinding,
        endBinding: null,
      };
    } else if (this.tool === "select" && this.agentLockAt(screen)) {
      // Another user's agent is working there: look, but do not touch.
      this.options.onNotice?.(
        "Здесь работает агент — править можно будет, когда его правки примут или отклонят",
      );
      this.interaction = {
        kind: "pan",
        pointerId: event.pointerId,
        start: screen,
        camera: this.camera,
      };
    } else {
      const handle = this.handleAt(screen);
      const selected = this.selectedNode();
      const hit = this.nodeAt(screen);
      // A bundle's own words: the bundle whole, its words dragged along it.
      const words = handle || event.shiftKey ? null : this.bundleLabelAt(screen);
      // A label sits over its segment's midpoint handle: the label wins.
      const labelledLine = handle || words ? undefined : this.labelAt(screen);
      // A line in a group (not entered) is picked with its group, by its label too.
      const labelled =
        labelledLine && this.unitFor(labelledLine).length === 1 ? labelledLine : undefined;
      // A bundled link's label picks that link, not its bundle, as a line's does.
      const linkLabel = !!labelled && this.bundles.owners.has(labelled.id);
      if (
        !handle &&
        !event.shiftKey &&
        !words &&
        !linkLabel &&
        this.selectBundleAt(hit ?? this.labelAt(screen), world)
      ) {
        this.app.canvas.releasePointerCapture(event.pointerId);
        return;
      }
      const bend = handle || labelled || words ? null : this.bendAt(screen);
      const run = handle || labelled || words ? null : this.runAt(screen);
      if (words) {
        this.selectedIds = [...(this.bundles.bundles.get(words)?.members ?? [])];
        this.interaction = { kind: "bundleLabel", pointerId: event.pointerId, block: words };
        this.emit();
      } else if (labelled) {
        if (event.shiftKey) {
          this.selectedIds = toggled(this.selectedIds, labelled.id);
        } else {
          this.selectedIds = [labelled.id];
          // On its own part while its bundle routes it (bundle.ts bundledLine).
          const home = bundledLabelHome(
            (this.unbundled.get(labelled.id) ?? labelled) as StyledLine,
            this.bundles,
          );
          this.interaction = {
            kind: "label",
            pointerId: event.pointerId,
            id: labelled.id,
            path: linePath(labelled),
            home: home ?? 0.5,
            bundled: home !== null,
          };
        }
        this.emit();
      } else if (run) {
        this.interaction = {
          kind: "channel",
          pointerId: event.pointerId,
          id: run.line.id,
          axis: run.axis,
        };
      } else if (bend) {
        this.interaction = {
          kind: "bend",
          pointerId: event.pointerId,
          id: bend.line.id,
          index: bend.index,
          original: bend.insert
            ? insertBend(bend.line, bend.index, segmentMidpoints(bend.line)[bend.index] as Point)
            : bend.line,
        };
      } else if (handle && this.multiBox()) {
        this.interaction = {
          kind: "scale",
          pointerId: event.pointerId,
          handle: handle as BoxHandle,
          box: this.multiBox() as Box,
          originals: this.withContent(this.selectedIds, true),
        };
      } else if (
        handle &&
        selected &&
        (selected.type === "sequence" ||
          selected.type === "mindmap" ||
          selected.type === "datamodel")
      ) {
        // A diagram's corners pull its box; its content stays as it is.
        this.interaction = {
          kind: "diagramBox",
          pointerId: event.pointerId,
          id: selected.id,
          handle: handle as CornerHandle,
          original: selected,
          content: this.diagramContent(selected),
        };
      } else if (handle && selected) {
        // A bundled link's end is dragged from where the line itself has it.
        const own = this.unbundled.get(selected.id) ?? selected;
        if (own.type === "line") {
          this.bundleDrag = {
            lineId: own.id,
            handle: handle as "start" | "end",
            block: this.bundles.owners.get(own.id) ?? null,
            snapshot: this.bundles,
            original: own,
            start: world,
            moved: false,
          };
        }
        this.interaction = {
          kind: "resize",
          pointerId: event.pointerId,
          id: selected.id,
          handle,
          original: own,
        };
      } else if (hit || labelledLine) {
        const node = (hit ?? labelledLine) as StyledNode;
        // Shift toggles the node (with its group); a click on an unselected
        // node selects only it (its group); dragging moves the whole selection.
        const unit = this.unitFor(node);
        if (event.shiftKey) {
          const all = unit.every((id) => this.selectedIds.includes(id));
          this.selectedIds = all
            ? this.selectedIds.filter((id) => !unit.includes(id))
            : [...this.selectedIds, ...unit.filter((id) => !this.selectedIds.includes(id))];
        } else if (!this.selectedIds.includes(node.id)) {
          this.selectedIds = unit;
        }
        if (this.selectedIds.includes(node.id)) {
          this.interaction = {
            kind: "move",
            pointerId: event.pointerId,
            start: world,
            grabbed: node,
            originals: this.withContent(this.selectedIds, true),
          };
        }
        this.emit();
      } else {
        // Empty space: rubber-band selection (Shift adds to the selection);
        // a plain click leaves entered groups.
        const base = event.shiftKey ? this.selectedIds : [];
        if (!event.shiftKey) {
          this.context = [];
        }
        this.selectedIds = base;
        this.interaction = {
          kind: "marquee",
          pointerId: event.pointerId,
          start: world,
          current: world,
          base,
          touch: event.altKey,
        };
        this.emit();
      }
    }
    const kind = this.interaction.kind;
    if (
      kind === "draw" ||
      kind === "move" ||
      kind === "resize" ||
      kind === "diagramBox" ||
      kind === "scale" ||
      kind === "bend" ||
      kind === "label" ||
      kind === "bundleLabel" ||
      kind === "row"
    ) {
      this.history?.step(); // one drag = one undo step
    }
    this.updateCursor(screen);
    this.render();
  };

  private agentLockAt(screen: Point): boolean {
    if (this.agentLocks.size === 0) return false;
    const node = this.nodeAt(screen) ?? this.labelAt(screen);
    return node !== undefined && node !== null && this.agentLocked(node.id);
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    const screen = this.localPoint(event);
    const world = screenToWorld(this.camera, screen);
    this.lastPointer = screen;
    this.pointerInside = true;
    this.publishCursor(world);
    this.shiftDown = event.shiftKey;
    const interaction = this.interaction;
    // The button went up where we did not hear it: the drag is over.
    if (
      interaction.kind !== "idle" &&
      event.pointerType === "mouse" &&
      event.buttons === 0 &&
      interaction.pointerId === event.pointerId
    ) {
      this.onPointerUp(event);
      return;
    }

    switch (interaction.kind) {
      case "idle": {
        this.updatePlus(screen);
        this.updatePointerHover(screen);
        this.updateCursor(screen);
        this.updateSeqGap(screen);
        this.updateAddPort(screen);
        this.updateSheetHover(world);
        const found = this.tool === "line" ? this.connectionAt(screen) : null;
        const target = found && this.placeOnSide(found, null, "start").target;
        if (JSON.stringify(target) !== JSON.stringify(this.connectTarget)) {
          this.connectTarget = target;
          this.render();
        }
        return;
      }
      case "plus": {
        if (Math.hypot(screen.x - interaction.start.x, screen.y - interaction.start.y) < 4) return;
        // Dragged off the «+»: a line from that side, like the line tool.
        const node = this.nodes.find((candidate) => candidate.id === interaction.id);
        if (node?.type === "line" || !node) return;
        const startBinding = this.placeOnSide(
          { nodeId: node.id, side: interaction.side, t: 0.5 },
          null,
          "start",
        ).target;
        this.dropPlusHover();
        this.interaction = {
          kind: "draw",
          pointerId: interaction.pointerId,
          tool: "line",
          start: anchorPoint(node, interaction.side),
          current: world,
          startBinding,
          endBinding: null,
        };
        this.render();
        return;
      }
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
        if (interaction.tool === "line") {
          const target = this.connectionAt(screen, interaction.startBinding?.nodeId);
          interaction.endBinding = target && this.placeOnSide(target, null, "end").target;
          this.connectTarget = interaction.endBinding;
        }
        this.render();
        // The panel's «Новый контейнер» shows the size being drawn.
        if (interaction.tool === "container") this.emit();
        return;
      case "bundle": {
        // The trunk follows the pointer, on the grid.
        const bundle = this.bundles.bundles.get(interaction.block);
        if (this.locked || !bundle) return;
        const offset = movedOffset(interaction.offset, {
          x: world.x - interaction.start.x,
          y: world.y - interaction.start.y,
        });
        updateBundle(this.doc, bundle.block, { ...bundle.settings, offset });
        return;
      }
      case "move": {
        const raw = { x: world.x - interaction.start.x, y: world.y - interaction.start.y };
        let delta = groupDelta(interaction.grabbed, raw.x, raw.y, this.grid);
        // Blocks line up with their neighbours (⌥/Alt: the grid only), unless
        // «Направляющие» are off.
        const guides =
          event.altKey || !this.canvasPrefs.guides
            ? null
            : this.guidesFor(interaction.originals, raw, delta);
        if (guides) delta = guides.delta;
        interaction.guides =
          guides && (guides.lines.length > 0 || guides.gaps.length > 0) ? guides : null;
        if (delta.x === 0 && delta.y === 0) {
          this.render();
          return;
        }
        // Where the moved nodes would land: the frame under the pointer.
        const moving = outermost(this.tree, this.selectedIds);
        const grabbed =
          interaction.originals.find((node) => node.id === interaction.grabbed.id) ??
          interaction.originals[0];
        const centre =
          grabbed && grabbed.type !== "line"
            ? centerOf(nodeBounds(translateNode(grabbed, delta.x, delta.y)))
            : world;
        interaction.target = holderAt(
          this.nodes,
          this.tree,
          centre,
          new Set([...interaction.originals.map((node) => node.id), ...this.agentLocks]),
          moving,
        );
        // A connector dragged on its own stays attached: its bound ends keep
        // following their shapes, only its bends and free ends move. (Ends
        // are detached by dragging the end itself.)
        this.doc.transact(() => {
          for (const original of interaction.originals) {
            updateNode(
              this.doc,
              original.id,
              positionOf(translateNode(original, delta.x, delta.y)),
            );
          }
        });
        return;
      }
      case "label": {
        // The label's centre goes to the grid point under the pointer, but its
        // home (the middle of the line; a bus link's: of its last run)
        // attracts it — it is rarely on the grid —, and it snaps back onto
        // the line nearby. ⌥/Alt drags freely (label-drag.ts dragLabel).
        const { path, home } = interaction;
        const placed = dragLabel(
          path,
          world,
          snapPoint(world),
          this.camera.zoom,
          event.altKey,
          home,
        );
        if (interaction.bundled) {
          // Kept apart from the free line's place; back home, the default.
          updateNode(this.doc, interaction.id, {
            bundleLabel: placed.atHome ? undefined : { t: placed.t, offset: placed.offset },
          });
        } else {
          updateNode(this.doc, interaction.id, { labelT: placed.t, labelOffset: placed.offset });
        }
        return;
      }
      case "bundleLabel": {
        // Along the shared stretch nearest the pointer, snapped as a line's
        // label; back at the automatic place the setting goes.
        const bundle = this.bundles.bundles.get(interaction.block);
        if (!bundle?.label) return;
        const at = dragBundleLabel(
          bundle.label,
          world,
          snapPoint(world),
          this.camera.zoom,
          event.altKey,
        );
        const { labelAt: _old, ...rest } = bundle.settings;
        updateBundle(this.doc, interaction.block, at ? { ...rest, labelAt: at } : rest);
        return;
      }
      case "channel": {
        // The run goes to the grid line under the pointer; stored relative to
        // the connected shapes, so it keeps its place when they move.
        const line = this.nodes.find((node) => node.id === interaction.id);
        if (line?.type !== "line") return;
        const { axis } = interaction;
        const t = channelFraction(line, shapeMap(this.nodes), axis, snap(world[axis]));
        updateNode(this.doc, line.id, { channels: { ...line.channels, [axis]: t } });
        return;
      }
      case "seqHead":
      case "seqItem": {
        interaction.current = world;
        const far = Math.hypot(world.x - interaction.start.x, world.y - interaction.start.y);
        if (!interaction.moved && far * this.camera.zoom > 4) {
          interaction.moved = true;
          this.updateCursor(screen);
          this.emit();
        }
        this.render();
        return;
      }
      case "seqMessage":
      case "mindDrag": {
        interaction.current = world;
        this.render();
        return;
      }
      case "row": {
        // The row's height follows its far edge (on the grid); its container
        // grows or shrinks by as much, and the rows after it move with it.
        const rows = this.nodes.find((node) => node.id === interaction.rows);
        const row = this.nodes.find((node) => node.id === interaction.row);
        if (rows?.type !== "container" || row?.type !== "container") return;
        const size = resizeRow(rows, row, snap(world.y, this.grid));
        if (size.row === row.height) return;
        this.doc.transact(() => {
          updateNode(this.doc, row.id, { height: size.row });
          updateNode(this.doc, rows.id, { height: size.rows });
        });
        return;
      }
      case "bend": {
        const moved = moveBend(interaction.original, interaction.index, world, {
          constrain: event.shiftKey,
          grid: this.grid,
        });
        updateNode(this.doc, interaction.id, { points: moved.points ?? [] });
        return;
      }
      case "marquee": {
        interaction.current = world;
        interaction.touch = event.altKey;
        this.marqueeSelect(interaction);
        return;
      }
      case "scale": {
        const to = scaleBox(interaction.box, interaction.handle, world, event.shiftKey, this.grid);
        const scaled = scaleNodes(interaction.originals, interaction.box, to, this.grid);
        this.doc.transact(() => {
          for (const node of scaled) {
            // A sheet scaled with the rest is «Свой размер» from then on.
            const resized =
              node.type === "frame" &&
              interaction.originals.some(
                (original) =>
                  original.id === node.id &&
                  original.type !== "line" &&
                  (original.width !== node.width || original.height !== node.height),
              );
            updateNode(this.doc, node.id, {
              ...geometryOf(node),
              ...(resized && resizedFormat(node)),
            });
          }
        });
        return;
      }
      case "diagramBox": {
        const { original } = interaction;
        const { box, room } = resizeDiagram(
          nodeBounds(original),
          interaction.content,
          interaction.handle,
          world,
          this.grid,
        );
        updateNode(this.doc, original.id, { ...box, room: room ?? undefined });
        return;
      }
      case "resize": {
        const original = interaction.original;
        if (original.type === "line") {
          const handle = interaction.handle as "start" | "end";
          // A bundled link's end pulled off takes the link out of its bundle
          // (tidied, or rejoined, when the end is let go: dropLineEnd).
          const drag = this.bundleDrag;
          if (drag && !drag.moved) {
            const off = Math.hypot(world.x - drag.start.x, world.y - drag.start.y);
            if (off * this.camera.zoom <= 6) {
              if (drag.block) return;
            } else {
              drag.moved = true;
              if (drag.block) leaveBundle(this.doc, [original.id]);
            }
          }
          // Over a shape the end attaches to it (a side anchor, or floating).
          const found = this.connectionAt(screen);
          // On a side the end takes the slot under the pointer; the side's
          // other ends shift to make room (dragging along a side reorders).
          const placed = found ? this.placeOnSide(found, original.id, handle) : null;
          const target = placed?.target ?? null;
          this.connectTarget = target;
          const moved = moveLineEnd(original, handle, world, {
            constrain: event.shiftKey,
            grid: this.grid,
          });
          const point = this.bindingPoint(
            target,
            handle === "start" ? { x: moved.x1, y: moved.y1 } : { x: moved.x2, y: moved.y2 },
          );
          const binding = this.bindingFor(target);
          this.doc.transact(() => {
            if (placed) {
              this.writeSideOrders(placed.others);
            }
            updateNode(
              this.doc,
              interaction.id,
              handle === "start"
                ? { x1: point.x, y1: point.y, startBinding: binding }
                : { x2: point.x, y2: point.y, endBinding: binding },
            );
          });
          this.render();
        } else if (original.type === "text") {
          // A text pulled by a side or a corner keeps that width from then
          // on; its height follows its words (fitText).
          const { x, width } = resizeBox(original, interaction.handle as BoxHandle, world, {
            grid: this.grid,
          });
          updateNode(this.doc, interaction.id, { x, width, autoWidth: undefined });
        } else {
          // A sheet pulled by its edge is «Свой размер» from then on.
          updateNode(this.doc, interaction.id, {
            ...resizeBox(original, interaction.handle as BoxHandle, world, {
              square: event.shiftKey,
              grid: this.grid,
            }),
            ...(original.type === "frame" && resizedFormat(original)),
          });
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
    if (interaction.kind === "resize" && this.bundleDrag) {
      this.dropLineEnd(screenToWorld(this.camera, this.localPoint(event)));
    }
    if (interaction.kind === "bend") {
      // A bend dragged back into line (or onto a neighbour) disappears.
      const line = this.nodes.find((node) => node.id === interaction.id);
      if (line?.type === "line") {
        const simplified = simplifyBends(line);
        if ((simplified.points ?? []).length !== (line.points ?? []).length) {
          updateNode(this.doc, line.id, { points: simplified.points ?? [] });
        }
      }
    }
    if (interaction.kind === "move" && interaction.target !== undefined) {
      this.dropInto(interaction.target);
    }
    if (interaction.kind === "mindDrag") {
      const node = this.nodes.find((other) => other.id === interaction.id);
      const world = screenToWorld(this.camera, this.localPoint(event));
      this.cancelInteraction();
      const moved = Math.hypot(world.x - interaction.start.x, world.y - interaction.start.y);
      if (node?.type === "mindmap" && moved * this.camera.zoom > 6 && event.type === "pointerup") {
        const target = mindHit(this.mindLayout(node), this.diagramLocal(node, world));
        const root = (node.mindmap ?? parseMindmap(null)).root;
        if (target && target !== interaction.item) {
          const next = reparent(root, interaction.item, target);
          if (next !== root) this.writeMindmap(node, next);
        }
      }
      this.render();
      this.emit();
      return;
    }
    if (interaction.kind === "seqMessage" && event.type === "pointerup") {
      const node = this.nodes.find((other) => other.id === interaction.id);
      const world = screenToWorld(this.camera, this.localPoint(event));
      this.cancelInteraction();
      if (node?.type === "sequence") {
        const layout = this.seqLayout(node);
        // In the diagram's own units.
        const start = this.diagramLocal(node, interaction.start);
        const to = this.seqPullTarget(node, layout, { ...interaction, current: world });
        if (to) {
          // Not written yet: its words and type are asked for by its arrow
          // (Enter writes it, Esc drops it).
          this.selectedIds = [node.id];
          this.seqDraft = {
            nodeId: node.id,
            from: interaction.from,
            to,
            index: insertIndex(layout, start.y),
            text: "",
            kind: "sync",
            y: start.y,
          };
        }
      }
      this.render();
      this.emit();
      return;
    }
    if (interaction.kind === "seqHead" || interaction.kind === "seqItem") {
      this.cancelInteraction();
      if (interaction.moved && event.type === "pointerup") {
        interaction.current = screenToWorld(this.camera, this.localPoint(event));
        this.dropSeq(interaction);
      }
      this.updateCursor(this.localPoint(event));
      this.render();
      this.emit();
      return;
    }
    if (interaction.kind === "plus" && event.type === "pointerup") {
      this.cancelInteraction();
      this.continueFrom(interaction.id, interaction.side);
      return;
    }
    if (interaction.kind === "draw" && event.type === "pointerup") {
      interaction.current = screenToWorld(this.camera, this.localPoint(event));
      this.shiftDown = event.shiftKey;
      const { id: _draft, ...drafted } = this.draftNode(interaction);
      // A container drawn dashed takes its own border once it is drawn.
      if (drafted.type === "container") drafted.container = this.newContainer.settings;
      // A line attached to a port takes its protocol as its label.
      if (drafted.type === "line" && !drafted.text) {
        const protocol = [interaction.endBinding, interaction.startBinding]
          .map((target) => target?.port && this.portOf(target.nodeId, target.port)?.protocol)
          .find(Boolean);
        if (protocol) drafted.text = protocol;
      }
      // A decision's ways out are «да», then «нет».
      const from = drafted.type === "line" ? drafted.startBinding?.nodeId : undefined;
      const decision = from ? this.nodes.find((node) => node.id === from) : undefined;
      if (
        drafted.type === "line" &&
        !drafted.text &&
        decision?.type === "shape" &&
        decision.kind === "decision"
      ) {
        const label = decisionLabel(
          this.nodes.flatMap((node) =>
            node.type === "line" && node.startBinding?.nodeId === decision.id ? [node.text] : [],
          ),
        );
        if (label) drafted.text = label;
      }
      // A shape or frame drawn inside a frame goes into it.
      const into =
        drafted.type === "line" || drafted.type === "sticker"
          ? null
          : holderAt(
              [...this.nodes, { ...drafted, id: "draft" } as StyledNode],
              this.tree,
              interaction.start,
              this.agentLocks,
              ["draft"],
            );
      const node = into ? { ...drafted, parent: into } : drafted;
      this.doc.transact(() => {
        for (const [target, end] of [
          [interaction.startBinding, "start"],
          [interaction.endBinding, "end"],
        ] as const) {
          if (target) {
            this.writeSideOrders(this.placeOnSide(target, null, end).others);
          }
        }
        const id = addNode(this.doc, node);
        if (node.type === "container" && this.newContainer.capture) {
          for (const child of capturedChildren(this.nodes, this.tree, node, into)) {
            updateNode(this.doc, child, { parent: id });
          }
        }
        this.selectedIds = [id];
      });
      if (
        node.type === "rect" ||
        node.type === "ellipse" ||
        node.type === "triangle" ||
        node.type === "shape"
      ) {
        this.fresh = this.selectedIds[0] ?? null;
      }
      this.tool = "select"; // like Figma: back to selection after drawing
      // A new sticker or text is written straight away.
      if (node.type === "text") this.newText = this.selectedIds[0] ?? null;
      if (node.type === "sticker" || node.type === "text") {
        this.startEditing(this.selectedIds[0] as string);
      }
    }
    this.connectTarget = null;
    this.cancelInteraction();
    // A drag's layouts settle once it ends (not under the pointer).
    if (interaction.kind === "move") this.settleLayouts();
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
    this.refreshHover();
    this.render();
  };

  // The view moved under a pointer that stayed: what it is over now (the
  // «+» of the block it was over must not stay behind).
  private refreshHover(): void {
    const at = this.pointerInside ? this.lastPointer : null;
    if (!at || this.interaction.kind !== "idle") return;
    this.updatePlus(at);
    this.updatePointerHover(at);
    this.updateCursor(at);
    this.updateAddPort(at);
  }

  // ⌥/Alt pressed or let go while a marquee is drawn: it switches between
  // taking what lies in it and what it touches.
  private touchMarquee(touch: boolean): boolean {
    const interaction = this.interaction;
    if (interaction.kind !== "marquee") return false;
    interaction.touch = touch;
    this.marqueeSelect(interaction);
    return true;
  }

  // The marquee's selection: what lies in it (with ⌥/Alt: what it touches),
  // a group whole, a frame without its content.
  private marqueeSelect(interaction: Extract<Interaction, { kind: "marquee" }>): void {
    const box = marqueeBox(interaction.start, interaction.current);
    const inside = (interaction.touch ? nodesTouchingBox : nodesInBox)(this.nodes, box);
    const ids = [...interaction.base];
    // A node in a group brings the whole group.
    for (const node of inside) {
      const context = inContext(chainOf(node), this.context) ? this.context : [];
      for (const id of unitIds(this.nodes, node, context)) {
        if (!ids.includes(id)) {
          ids.push(id);
        }
      }
    }
    // A frame and its content: the frame alone (it takes its content along).
    this.selectedIds = outermost(this.tree, ids);
    this.render();
    this.emit();
  }

  private readonly onDoubleClick = (event: MouseEvent): void => {
    if (this.locked || this.tool !== "select") {
      return;
    }
    const screen = this.localPoint(event);
    const world = screenToWorld(this.camera, screen);
    // Inside the diagram being edited: a map's node, a message's words or a
    // participant's name are typed in place.
    const edited = this.editedDiagram();
    if (edited?.type === "sequence") {
      const hit = this.seqAt(world, edited);
      if (hit && "pick" in hit) {
        if (hit.pick.participant) this.startSeqLabel("participant", hit.pick.participant);
        else if (hit.pick.item) this.startSeqLabel("message", hit.pick.item);
      }
      return;
    }
    if (edited?.type === "datamodel") return;
    if (edited) {
      const item = this.mindAt(world, edited);
      if (item) {
        this.pickMind(edited.id, item);
        this.startMindEdit(item);
      }
      return;
    }
    // On a bundle's own words (dragged off its trunk too): typed in place.
    const words = this.bundleLabelAt(screen);
    if (words) {
      this.startBundleLabel(words);
      return;
    }
    const node = this.labelAt(screen) ?? this.nodeAt(screen);
    // On a bus's shared trunk (a link's own part is the line itself): the
    // bundle's own words, typed in place.
    if (!node || node.type === "frame" || node.type === "container") {
      const block = bundleAt(this.bundles, world, BUNDLE_HIT / this.camera.zoom, true);
      if (block && this.bundles.bundles.get(block)?.bus) {
        this.startBundleLabel(block);
        return;
      }
    }
    // On a group (not entered yet): go into it and select what is under the
    // pointer there.
    if (node) {
      if (!inContext(chainOf(node), this.context)) {
        this.context = [];
      }
      const group = unitGroup(node, this.context);
      if (group) {
        this.context = [...this.context, group];
        this.selectedIds = unitIds(this.nodes, node, this.context);
        this.render();
        this.emit();
        return;
      }
    }
    // On a bend: remove it; anywhere else on a node: edit its label (lines too).
    if (
      node?.type === "line" &&
      node.style.routing !== "orthogonal" &&
      this.removeBendAt(node, screen)
    ) {
      return;
    }
    // On a diagram: edit it, picking what is under the pointer.
    if (node?.type === "sequence" || node?.type === "mindmap" || node?.type === "datamodel") {
      this.enterDiagram(node.id, world);
      return;
    }
    if (node) {
      this.startEditing(node.id);
    }
  };

  // Removes the bend under `screen` (double-click); false when there is none.
  private removeBendAt(line: LineNode, screen: Point): boolean {
    const world = screenToWorld(this.camera, screen);
    const reach = HANDLE_SIZE / this.camera.zoom;
    const bend = (line.points ?? []).findIndex(
      (p) => Math.hypot(p.x - world.x, p.y - world.y) <= reach,
    );
    if (bend === -1) {
      return false;
    }
    this.history?.step();
    updateNode(this.doc, line.id, { points: removeBend(line, bend).points ?? [] });
    this.selectedIds = [line.id];
    this.render();
    this.emit();
    return true;
  }

  // Right click: the page shows its menu for the selection; a node under the
  // pointer that is not selected yet becomes the selection (its group),
  // empty space clears it.
  private readonly onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
    if (this.locked || this.tool !== "select" || this.interaction.kind !== "idle") {
      return;
    }
    const screen = this.localPoint(event);
    // Inside the diagram being edited the menu is for it; outside its frame
    // the diagram is left first.
    const edited = this.editedDiagram();
    if (edited) {
      if (inEditFrame(this.screenBox(nodeBounds(edited)), screen)) return;
      this.exitDiagram();
    }
    const node = this.labelAt(screen) ?? this.nodeAt(screen);
    if (node) {
      if (!this.selectedIds.includes(node.id)) {
        this.selectedIds = this.unitFor(node);
      }
    } else {
      this.selectedIds = [];
      this.context = [];
    }
    this.render();
    this.emit();
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || isTypingTarget(event.target)) {
      return;
    }
    // Buttons, switches and the outline keep their native activation and
    // tab order; diagram shortcuts only act when focus is on the canvas.
    if (
      ["Enter", " ", "Tab"].includes(event.key) &&
      event.target instanceof HTMLElement &&
      event.target.closest(
        "button, [role=button], [role=combobox], [role=switch], [role=tab], [role=option]",
      )
    )
      return;
    if (!["Meta", "Control", "Shift", "Alt"].includes(event.key)) this.clearAgentMarks();
    if (event.key === "Alt" && this.touchMarquee(true)) return;
    // Letters whatever the keyboard layout (R is R on a Russian one too).
    const letter = shortcutKey(event);
    const mod = event.metaKey || event.ctrlKey;
    // The diagram being edited has its own keys; selecting all, duplicating
    // and grouping do not reach into it.
    if (!mod && this.diagramKey(event, letter)) return;
    if (
      mod &&
      this.diagramEditing &&
      !event.altKey &&
      (letter === "a" || letter === "d" || letter === "g")
    ) {
      event.preventDefault();
      return;
    }
    // ⌘/Ctrl+D duplicates (and keeps the browser from bookmarking the page).
    if (
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      letter === "d" &&
      this.selectedIds.length > 0
    ) {
      event.preventDefault();
      this.duplicateSelection();
      return;
    }
    // ⌘Z undo, ⇧⌘Z / Ctrl+Y redo (inside text fields the native undo applies).
    // ⇧⌘E saves a PNG (viewers too).
    if (mod && event.shiftKey && !event.altKey && letter === "e") {
      event.preventDefault();
      this.options.onExport?.();
      return;
    }
    if (mod && !event.altKey && letter === "z") {
      event.preventDefault();
      if (event.shiftKey) {
        this.redo();
      } else {
        this.undo();
      }
      return;
    }
    if (event.ctrlKey && !event.metaKey && letter === "y") {
      event.preventDefault();
      this.redo();
      return;
    }
    // ⌘] / ⌘[ forward / backward; with ⌥ to front / back. Matched by physical
    // key, since ⌥ changes event.key on macOS.
    if (
      (event.metaKey || event.ctrlKey) &&
      (event.code === "BracketRight" || event.code === "BracketLeft")
    ) {
      event.preventDefault();
      const up = event.code === "BracketRight";
      this.arrangeSelection(event.altKey ? (up ? "front" : "back") : up ? "forward" : "backward");
      return;
    }
    if (mod && event.altKey && (letter === "g" || event.code === "KeyG")) {
      event.preventDefault();
      this.wrapInContainer();
      return;
    }
    // ⌘G groups, ⇧⌘G ungroups (and keeps the browser's find-next away).
    if (mod && !event.altKey && letter === "g") {
      event.preventDefault();
      if (event.shiftKey) {
        this.ungroupSelection();
      } else {
        this.groupSelection();
      }
      return;
    }
    // ⌘K: ask the agent about the selection (viewers too).
    if (mod && !event.altKey && !event.shiftKey && letter === "k" && this.options.onCommand) {
      event.preventDefault();
      this.options.onCommand();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && !event.altKey && letter === "a") {
      event.preventDefault();
      this.selectAll();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    // «/»: the «+ Вставить» palette; Shift+A: the same on «Блоки».
    if (!this.locked && event.shiftKey && letter === "a") {
      event.preventDefault();
      this.options.onInsertPalette?.("blocks");
      return;
    }
    if (!this.locked && letter === "/") {
      event.preventDefault();
      this.options.onInsertPalette?.("all");
      return;
    }
    // B: the selected lines into a bundle (or why not, as a notice).
    if (
      !this.locked &&
      !event.shiftKey &&
      letter === "b" &&
      this.selectedIds.length > 0 &&
      this.selectedNodes().every((node) => node.type === "line")
    ) {
      event.preventDefault();
      this.gatherSelection();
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
      } else if (this.selectedSheetPart()) {
        // A sheet's stamp or legend: back to the sheet.
        this.sheetPart = null;
      } else if (this.context.length > 0) {
        // Inside a group: back to the group itself.
        const group = this.context.at(-1) as string;
        this.context = this.context.slice(0, -1);
        this.selectedIds = groupMembers(this.nodes, group).map((node) => node.id);
      } else {
        this.selectedIds = [];
      }
      this.updateCursor();
      this.render();
      this.emit();
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      const part = this.selectedSheetPart();
      if (this.selectedPort) this.deletePort();
      else if (part) this.deleteSheetPart(part.part);
      else this.deleteSelection();
      return;
    }
    // A bundle selected whole: its own words.
    const whole = event.key === "Enter" ? this.wholeBundle() : null;
    if (whole) {
      event.preventDefault();
      this.startBundleLabel(whole.block);
      return;
    }
    const single = this.selectedNode();
    if (event.key === "Enter" && single) {
      event.preventDefault();
      // A diagram is edited in its own mode; anything else, its words.
      if (single.type === "sequence" || single.type === "mindmap" || single.type === "datamodel")
        this.enterDiagram(single.id);
      else this.startEditing(single.id);
      return;
    }
    if (!letter) return;
    const tool = TOOL_KEYS[letter];
    if (tool && !event.repeat) {
      this.setTool(tool);
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.shiftDown = event.shiftKey;
    if (event.key === "Alt") this.touchMarquee(false);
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

// A new sequence diagram starts empty: its first participant's place and a
// card offering participants (new ones, or blocks of the page) show in its
// edit mode (sequence-edit.ts, SequenceOverlay.tsx).
function starterSequence(): SequenceSettings {
  return { participants: [], items: [] };
}

// A new mind map's tree: a theme in the centre and three branches.
function starterMindmap(): MindNode {
  const branch = (text: string): MindNode => ({ id: crypto.randomUUID(), text, children: [] });
  return {
    id: crypto.randomUUID(),
    text: "Тема",
    layout: "mindmap",
    children: [branch("Цели"), branch("Идеи"), branch("Риски")],
  };
}

function handleCursor(handle: Handle): string {
  return handle === "start" || handle === "end" ? "crosshair" : BOX_HANDLE_CURSORS[handle];
}

// The point of a shape's side nearest to `p` (sampled along the side's
// outline) and its position `t` along the side.
function nearestOnSide(shape: StyledShape, side: Side, p: Point): { t: number; distance: number } {
  const SAMPLES = 12;
  let best = { t: 0.5, distance: Number.POSITIVE_INFINITY };
  let previous: { t: number; point: Point } | null = null;
  for (let k = 0; k <= SAMPLES; k++) {
    const t = 0.04 + (0.92 * k) / SAMPLES;
    const point = sidePoint(shape, side, t);
    if (previous) {
      const a = previous.point;
      const dx = point.x - a.x;
      const dy = point.y - a.y;
      const lengthSq = dx * dx + dy * dy;
      const u =
        lengthSq === 0
          ? 0
          : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
      const distance = Math.hypot(p.x - (a.x + u * dx), p.y - (a.y + u * dy));
      if (distance < best.distance) {
        best = { t: previous.t + (t - previous.t) * u, distance };
      }
    }
    previous = { t, point };
  }
  return best;
}

// A frame's drawing: its own view, then its content in a container that the
// mask (the frame's outline) cuts off when the frame clips.
interface FrameGroup {
  group: Container;
  mask: Graphics;
  content: Container;
}

// Puts node views into their containers: the page layer, or the content of
// the frame they are in; in drawing order (each frame before its content).
// Frames that are gone lose their group; stale children are taken out.
// The overlap of two boxes, null when they do not overlap.
function intersectBox(a: Box, b: Box): Box | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
}

// Runs `work` when the browser is idle (a moment later where it cannot
// tell), with how long it may take.
function whenIdle(work: (deadline: { timeRemaining(): number }) => void): { cancel(): void } {
  if (typeof requestIdleCallback === "function") {
    const handle = requestIdleCallback(work, { timeout: 2000 });
    return { cancel: () => cancelIdleCallback(handle) };
  }
  const handle = window.setTimeout(() => {
    const end = performance.now() + 8;
    work({ timeRemaining: () => Math.max(0, end - performance.now()) });
  }, 100);
  return { cancel: () => window.clearTimeout(handle) };
}

function placeViews(
  nodes: readonly StyledNode[],
  tree: FrameTree,
  views: ReadonlyMap<string, NodeView>,
  root: Container,
  groups: Map<string, FrameGroup>,
): void {
  const counts = new Map<Container, number>();
  const place = (container: Container, child: Container) => {
    const index = counts.get(container) ?? 0;
    container.addChildAt(child, Math.min(index, container.children.length));
    counts.set(container, index + 1);
  };
  const frames = new Set<string>();
  for (const node of nodes) {
    const view = views.get(node.id);
    const up = tree.parent.get(node.id);
    const container = (up && groups.get(up)?.content) || root;
    if (node.type !== "frame" && node.type !== "container") {
      if (view) place(container, view.root);
      continue;
    }
    // A frame without a view (not shown yet) still holds and clips its
    // content, part of which may show.
    frames.add(node.id);
    let frame = groups.get(node.id);
    if (!frame) {
      frame = { group: new Container(), mask: new Graphics(), content: new Container() };
      groups.set(node.id, frame);
    }
    // Its stamp and legend (the view's overlay) over its content.
    const parts = view
      ? [view.root, frame.mask, frame.content, view.overlay]
      : [frame.mask, frame.content];
    parts.forEach((part, i) => {
      frame.group.addChildAt(part, Math.min(i, frame.group.children.length));
    });
    const clip = node.type === "frame" && node.clip !== false;
    frame.mask.clear();
    if (clip) {
      const { points } = nodeOutline(node, node.style.radius);
      frame.mask.poly(points.flatMap((p) => [p.x, p.y])).fill(0xffffff);
    }
    frame.mask.visible = clip;
    frame.content.mask = clip ? frame.mask : null;
    place(container, frame.group);
  }
  // Whatever was not placed this time (moved elsewhere already, or deleted).
  // (Pixi throws when asked to remove an empty range.)
  const trim = (container: Container) => {
    const keep = counts.get(container) ?? 0;
    if (container.children.length > keep) container.removeChildren(keep);
  };
  trim(root);
  for (const [id, frame] of groups) {
    trim(frame.content);
    if (!frames.has(id)) {
      frame.group.removeChildren();
      frame.content.removeChildren();
      frame.group.removeFromParent();
      frame.mask.destroy();
      frame.content.destroy();
      frame.group.destroy();
      groups.delete(id);
    }
  }
}

// Within `tolerance` of the box's outline.
function onEdge(box: Box, p: Point, tolerance: number): boolean {
  const inside = (grow: number) =>
    p.x >= box.x - grow &&
    p.x <= box.x + box.width + grow &&
    p.y >= box.y - grow &&
    p.y <= box.y + box.height + grow;
  return inside(tolerance) && !inside(-tolerance);
}
