// Pieces of the «+ Вставить» palette and the smart block's list: key caps,
// names with matched letters in bold, section titles and the tinted badges
// of what can be put in.
import { IconBox, IconCode, IconSelectAll, IconSparkles, IconUpload } from "@tabler/icons-react";
import { cn } from "cn";
import { type CSSProperties, type ReactNode, useState } from "react";
import { Icon } from "@/components/icon";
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

// A name with matched letters in bold.
export function Marked({ text, marks }: { text: string; marks: readonly [number, number][] }) {
  if (marks.length === 0) return <>{text}</>;
  const pieces: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of marks) {
    if (start > at) pieces.push(text.slice(at, start));
    pieces.push(
      <b key={start} className="font-semibold">
        {text.slice(start, end)}
      </b>,
    );
    at = end;
  }
  pieces.push(text.slice(at));
  return <>{pieces}</>;
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mt-0.5 flex items-center justify-between gap-2">
      <span className="font-semibold text-[11px] text-muted-foreground">{children}</span>
      {aside}
    </div>
  );
}

// A badge's ground: the colour's middle tone at 16 % on the popover (it reads
// in both themes); what is drawn on it takes the colour itself. A picture (a
// logo, a library image: sheet content, in print colours) is shown on the
// paper tone instead, so a dark one reads in the dark theme too.
export const tintStyle = (tint: string, picture = false): CSSProperties => ({
  background: `color-mix(in oklab, ${tint} 16%, var(${picture ? "--document" : "--popover"}))`,
  color: tint,
});

// Whether an item's badge shows a picture.
const showsPicture = (item: PaletteItem) =>
  (item.kind === "block" && item.block.icon !== undefined && iconifyEnabled()) ||
  item.kind === "icon" ||
  item.kind === "iconify";

// Diagrams' icons (24×24, stroked).
const DIAGRAM_ICONS: Record<PaletteDiagram, string> = {
  sequence: DIAGRAM_INFO.sequence.icon,
  mindmap: DIAGRAM_INFO.mindmap.icon,
  datamodel: "M4 4h16v16H4zM4 9h16M4 14.5h16M10 9v11",
};

export function DiagramIcon({ id, className }: { id: PaletteDiagram; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cn("size-4 flex-none", className)}
    >
      <path d={DIAGRAM_ICONS[id]} />
    </svg>
  );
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
  const form = (kind: Parameters<typeof ShapeGlyph>[0]["id"]) => (
    <ShapeGlyph id={kind} width={size + 6} height={size} mono />
  );
  switch (item.kind) {
    // A component: its master's form.
    case "component":
      return form(item.component.form);
    case "container":
      return <Icon icon={IconBox} className="size-4" />;
    case "block":
      return item.block.icon && iconifyEnabled() ? (
        <IconifyImage icon={item.block.icon} size={size} fallback={form(item.block.kind)} />
      ) : (
        form(item.block.kind)
      );
    case "named":
      return form("service");
    case "diagram":
      return <DiagramIcon id={item.diagram} className="size-4.5" />;
    case "icon":
      return (
        <span className="flex flex-none" style={{ width: size, height: size }}>
          <AssetImage projectId={projectId} assetId={item.asset.id} className="size-full" />
        </span>
      );
    case "iconify":
      return <IconifyImage icon={item.icon} size={size} fallback={form("service")} />;
    case "agent":
      return <Icon icon={IconSparkles} className="size-4" />;
    case "upload":
      return <Icon icon={IconUpload} className="size-4" />;
    case "import":
      return <Icon icon={IconCode} className="size-4" />;
    case "selection":
      return <Icon icon={IconSelectAll} className="size-4" />;
  }
}

// The colour an item's badge is tinted with.
export function itemTint(item: PaletteItem): string {
  switch (item.kind) {
    case "component":
      return item.component.tint;
    case "block":
      return blockTint(item.block);
    case "diagram":
      return diagramInfo(item.diagram).tint;
    case "agent":
      return TINTS.purple;
    case "import":
      return TINTS.blue;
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
