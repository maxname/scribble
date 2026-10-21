// Pieces of the «+ Вставить» palette and the smart block's list: key caps,
// names with what matched marked, section titles and the tinted badges of
// what can be put in.
import { cn } from "cn";
import { type CSSProperties, type ReactNode, useState } from "react";
import { DIAGRAM_INFO } from "./diagram";
import { AssetImage } from "./IconLibrary";
import { iconifyEnabled, iconUrl } from "./iconify";
import { blockTint, diagramInfo, type PaletteDiagram, type PaletteItem, TINTS } from "./palette";
import { ShapeGlyph } from "./ShapeGlyph";

export function KeyCap({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-4.5 min-w-4.5 flex-none items-center justify-center rounded-[4px] border bg-muted px-1 font-medium font-mono text-[10.5px] text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

// A name with what matched in bold — on the search's highlight (`highlight`,
// the palette's results) or plain (the smart block's list).
export function Marked({
  text,
  marks,
  highlight = false,
}: {
  text: string;
  marks: readonly [number, number][];
  highlight?: boolean;
}) {
  if (marks.length === 0) return <>{text}</>;
  const pieces: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of marks) {
    if (start > at) pieces.push(text.slice(at, start));
    pieces.push(
      highlight ? (
        <mark key={start} className="rounded-[2px] bg-mark font-bold text-foreground">
          {text.slice(start, end)}
        </mark>
      ) : (
        <b key={start} className="font-semibold">
          {text.slice(start, end)}
        </b>
      ),
    );
    at = end;
  }
  pieces.push(text.slice(at));
  return <>{pieces}</>;
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="font-semibold text-[11.5px] text-muted-foreground">{children}</span>
      {aside}
    </div>
  );
}

// A badge's ground: the colour at 16 % on the popover (it reads in both
// themes); what is drawn on it takes the colour itself. `TINTS.gray` is the
// muted ground and text. A picture (a logo, a library image: sheet content,
// in print colours) is shown on the paper tone instead, so a dark one reads
// in the dark theme too.
export const tintStyle = (tint: string, picture = false): CSSProperties =>
  picture
    ? {
        background: `color-mix(in oklab, ${tint === TINTS.gray ? "var(--muted-foreground)" : tint} 12%, var(--document))`,
        color: tint === TINTS.gray ? "var(--muted-foreground)" : tint,
      }
    : tint === TINTS.gray
      ? { background: "var(--muted)", color: "var(--muted-foreground)" }
      : { background: `color-mix(in oklab, ${tint} 16%, var(--popover))`, color: tint };

// Whether an item's badge shows a picture.
const showsPicture = (item: PaletteItem) =>
  (item.kind === "block" && item.block.icon !== undefined && iconifyEnabled()) ||
  item.kind === "icon" ||
  item.kind === "iconify";

// The palette's glyphs (24×24, stroked; the design's): diagrams, the
// container, ways of putting things in, and the generic blocks' forms (any
// other form is drawn by ShapeGlyph).
const GLYPHS = {
  sequence: DIAGRAM_INFO.sequence.icon,
  mindmap: DIAGRAM_INFO.mindmap.icon,
  datamodel:
    "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 9h18M9 9v11",
  container:
    "M5 3.5h14a2.5 2.5 0 0 1 2.5 2.5v12a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 18V6A2.5 2.5 0 0 1 5 3.5zM7.5 8.5h3a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1V9.5a1 1 0 0 1 1-1zM13.5 12h3a1 1 0 0 1 1 1v2.5a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1V13a1 1 0 0 1 1-1z",
  import: "m8 7-5 5 5 5M16 7l5 5-5 5",
  selection: "M4 7h11l-3-3M20 17H9l3 3",
  agent: "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z",
  upload: "M12 15V4M7 9l5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
  service:
    "M5.5 4h13A1.5 1.5 0 0 1 20 5.5v4a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 9.5v-4A1.5 1.5 0 0 1 5.5 4zM5.5 13h13a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-4A1.5 1.5 0 0 1 5.5 13zM8 7.5h.01M8 16.5h.01",
  database:
    "M5 6a7 2.6 0 1 0 14 0a7 2.6 0 1 0-14 0M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6",
  queue: "M5 7h14a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM8 7v10M13 7v10",
  storage: "M5 7c0-1.7 3.1-3 7-3s7 1.3 7 3l-1.5 11c-.3 1.3-2.7 2-5.5 2s-5.2-.7-5.5-2z",
  balancer: "M12 4v5M6 20v-4l6-7 6 7v4M10.5 4a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0",
  server:
    "M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 7h6M9 11h6M12 17h.01",
  user: "M8.5 8a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M5 20c1-4 4-6 7-6s6 2 7 6",
} as const;
// The dashed outline of «Внешняя система» (drawn beside its arrow).
const EXTERNAL = "M9 12h6M13 10l2 2-2 2";

function Glyph({ d, dashed, className }: { d: string; dashed?: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cn("size-[15px] flex-none", className)}
    >
      {dashed && <rect x="3" y="5" width="18" height="14" rx="2" strokeDasharray="3 2.4" />}
      <path d={d} />
    </svg>
  );
}

export function DiagramIcon({ id, className }: { id: PaletteDiagram; className?: string }) {
  return <Glyph d={GLYPHS[id]} className={className} />;
}

// An Iconify icon, loaded lazily; `fallback` until it is there (and when it
// cannot be).
export function IconifyImage({
  icon,
  size,
  fallback,
}: {
  icon: string;
  size: number;
  fallback: ReactNode;
}) {
  const [state, setState] = useState<"loading" | "shown" | "failed">("loading");
  return (
    <span className="relative flex flex-none items-center justify-center">
      {state !== "shown" && fallback}
      {state !== "failed" && (
        <img
          src={iconUrl(icon)}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          draggable={false}
          onLoad={() => setState("shown")}
          onError={() => setState("failed")}
          className={cn("object-contain", state === "shown" ? "" : "absolute opacity-0")}
          style={{ width: size, height: size }}
        />
      )}
    </span>
  );
}

// A form's glyph: the design's line icon for the main ones, else its outline.
function FormGlyph({ kind, size }: { kind: string; size: number }) {
  if (kind in GLYPHS) return <Glyph d={GLYPHS[kind as keyof typeof GLYPHS]} />;
  return (
    <ShapeGlyph
      id={kind as Parameters<typeof ShapeGlyph>[0]["id"]}
      width={size + 6}
      height={size}
      mono
    />
  );
}

// What is drawn for an item: a catalog block's icon (or its form while that
// loads, or without Iconify), a diagram's icon, a library image…
export function ItemGlyph({
  item,
  projectId,
  size = 18,
}: {
  item: PaletteItem;
  projectId: string;
  size?: number;
}) {
  switch (item.kind) {
    // A component: its master's form.
    case "component":
      return <FormGlyph kind={item.component.form} size={size} />;
    case "template":
      return <DiagramIcon id={item.template.kind} />;
    case "container":
      return <Glyph d={GLYPHS.container} />;
    case "block": {
      const form =
        item.block.id === "external" ? (
          <Glyph d={EXTERNAL} dashed />
        ) : (
          <FormGlyph kind={item.block.kind} size={size} />
        );
      return item.block.icon && iconifyEnabled() ? (
        <IconifyImage icon={item.block.icon} size={size} fallback={form} />
      ) : (
        form
      );
    }
    case "named":
      return <Glyph d={GLYPHS.service} />;
    case "diagram":
      return <DiagramIcon id={item.diagram} />;
    case "icon":
      return (
        <span className="flex flex-none" style={{ width: size, height: size }}>
          <AssetImage projectId={projectId} assetId={item.asset.id} className="size-full" />
        </span>
      );
    case "iconify":
      return (
        <IconifyImage
          icon={item.icon}
          size={size}
          fallback={<FormGlyph kind="service" size={size} />}
        />
      );
    case "agent":
      return <Glyph d={GLYPHS.agent} />;
    case "upload":
      return <Glyph d={GLYPHS.upload} />;
    case "import":
      return <Glyph d={GLYPHS.import} />;
    case "selection":
      return <Glyph d={GLYPHS.selection} />;
  }
}

// The colour an item's badge is tinted with.
export function itemTint(item: PaletteItem): string {
  switch (item.kind) {
    case "component":
      return item.component.tint;
    case "template":
      return diagramInfo(item.template.kind).tint;
    case "block":
      return blockTint(item.block);
    case "named":
    case "container":
      return TINTS.blue;
    case "diagram":
      return diagramInfo(item.diagram).tint;
    case "agent":
      return TINTS.purple;
    default:
      return TINTS.gray;
  }
}

// A square tinted badge with the item's glyph.
export function ItemBadge({
  item,
  projectId,
  size = 28,
  className,
}: {
  item: PaletteItem;
  projectId: string;
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn("flex flex-none items-center justify-center rounded-[7px]", className)}
      style={{ ...tintStyle(itemTint(item), showsPicture(item)), width: size, height: size }}
    >
      <ItemGlyph item={item} projectId={projectId} size={Math.round(size * 0.62)} />
    </span>
  );
}
