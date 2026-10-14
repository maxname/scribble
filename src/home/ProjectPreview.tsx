import type { PreviewShape, ShapesPreview } from "@shared/preview";
import { IconFrame } from "@tabler/icons-react";
import { cn } from "cn";
import type { ReactNode } from "react";
import { Icon } from "@/components/icon";
import { type CardThumbs, dotFor, type FrameThumb } from "./thumbnails";

// Where the thumbnail goes: a project card, a «Недавние» card or a list row.
type Size = "card" | "recent" | "row";

const FRAME = { fill: "#ffffff", stroke: "#ddd8d5" };
// Room round the sheet inside the preview area, px.
const INSET: Record<Size, number> = { card: 14, recent: 6, row: 4 };

const areaClass: Record<Size, string> = {
  card: "h-32 border-b bg-[radial-gradient(color-mix(in_oklab,var(--document-foreground)_12%,transparent)_1px,transparent_1.2px)] bg-size-[12px_12px]",
  recent: "h-14 w-21 rounded-[7px]",
  row: "h-7.5 w-11 rounded-[5px]",
};

// The cover (or the shown frame) of a project as a white sheet on the canvas
// tone; without frames the first page's content on the canvas itself; an
// empty project as a dashed sheet. The canvas is paper in both themes, as in
// the editor (bg-document, src/canvas/surface.ts): the drawing keeps its print
// colours.
export function ProjectPreview({
  thumbs,
  size,
  index,
  className,
  children,
}: {
  thumbs: CardThumbs;
  size: Size;
  // The frame to show (default: the cover).
  index?: number;
  className?: string;
  children?: ReactNode;
}) {
  const inset = INSET[size];
  return (
    <div
      aria-hidden
      className={cn("relative shrink-0 overflow-hidden bg-document", areaClass[size], className)}
    >
      {thumbs.kind === "frames" ? (
        <Drawing
          preview={thumbs.frames[index ?? thumbs.cover]?.preview ?? thumbs.frames[0]?.preview}
          inset={inset}
          sheet
          solid={size === "row"}
        />
      ) : thumbs.kind === "page" ? (
        <Drawing preview={thumbs.preview} inset={inset} solid={size === "row"} />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-document-muted-foreground text-xs">
          <span
            className={cn(
              "rounded-[3px] border-[1.5px] border-document-foreground/20 border-dashed bg-white",
              size === "card" ? "h-7.5 w-11" : size === "recent" ? "h-6 w-9" : "h-4 w-6",
            )}
          />
          {size === "card" && "Пустой проект"}
        </div>
      )}
      {children}
    </div>
  );
}

// The shapes fitted into the area (padded by `inset`), on a white sheet the
// shape of the frame when `sheet`.
function Drawing({
  preview,
  inset,
  sheet,
  solid,
}: {
  preview: ShapesPreview | undefined;
  inset: number;
  sheet?: boolean;
  solid: boolean;
}) {
  if (!preview) {
    return null;
  }
  const height = 100;
  const width = Math.max(0.05, preview.aspect) * height;
  // Without a sheet the content gets a little air of its own.
  const pad = sheet ? 0 : 0.06 * Math.max(width, height);
  return (
    <div className="absolute" style={{ inset }}>
      <svg
        aria-hidden="true"
        className="size-full overflow-visible"
        viewBox={`${-pad} ${-pad} ${width + 2 * pad} ${height + 2 * pad}`}
        preserveAspectRatio="xMidYMid meet"
        style={
          sheet
            ? {
                filter:
                  "drop-shadow(0 0 0.5px rgb(40 33 29 / 0.25)) drop-shadow(0 2px 4px rgb(40 33 29 / 0.08))",
              }
            : undefined
        }
      >
        {sheet && <rect width={width} height={height} fill="#ffffff" />}
        {preview.shapes.map((shape, index) => (
          <Shape
            // biome-ignore lint/suspicious/noArrayIndexKey: a static drawing
            key={index}
            shape={shape}
            width={width}
            height={height}
            // Rows are too small for outlines: shapes become soft blocks.
            solid={solid}
          />
        ))}
      </svg>
    </div>
  );
}

function Shape({
  shape,
  width,
  height,
  solid,
}: {
  shape: PreviewShape;
  width: number;
  height: number;
  solid: boolean;
}) {
  const x = shape.x * width;
  const y = shape.y * height;
  const w = shape.w * width;
  const h = shape.h * height;
  const frame = shape.k === "f";
  const fill = frame ? FRAME.fill : shape.fill;
  const stroke = frame ? FRAME.stroke : shape.stroke;
  const paint = solid
    ? { fill: frame ? "none" : (stroke ?? fill ?? "none"), opacity: 0.7, stroke: "none" }
    : { fill: fill ?? "none", stroke: stroke ?? "none", strokeWidth: 1 };
  const common = { ...paint, vectorEffect: "non-scaling-stroke" as const };
  if (shape.k === "e") {
    return <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} {...common} />;
  }
  if (shape.k === "t") {
    return <polygon points={`${x + w / 2},${y} ${x + w},${y + h} ${x},${y + h}`} {...common} />;
  }
  return <rect x={x} y={y} width={w} height={h} rx={frame ? 1 : 1.5} {...common} />;
}

// Over the card's preview: the shown frame's name and page on top and dots
// below while scrubbing; otherwise the count of frames and pages.
export function FrameOverlay({
  frames,
  index,
  pageCount,
  scrubbing,
}: {
  frames: FrameThumb[];
  index: number;
  pageCount: number;
  scrubbing: boolean;
}) {
  const frame = frames[index];
  const count = frames.length;
  if (count <= 1 || !frame) {
    return null;
  }
  if (!scrubbing) {
    return (
      <span className="absolute right-2 bottom-2 flex h-5 items-center gap-1.25 rounded-md border bg-card/92 px-1.75 font-medium text-[11px] text-muted-foreground tabular-nums">
        <Icon icon={IconFrame} className="size-3" />
        {count} · {pageCount} стр.
      </span>
    );
  }
  const dots = Math.min(count, 8);
  const active = dotFor(index, count);
  return (
    <>
      <span className="absolute inset-x-2 top-2 flex h-5.5 items-center gap-1.5 rounded-md border bg-card/94 px-2 text-[11.5px] shadow-control">
        <span className="min-w-0 flex-1 truncate font-medium">{frame.name}</span>
        <span className="whitespace-nowrap text-muted-foreground">
          {count > 8 ? `${index + 1} из ${count}` : frame.pageName}
        </span>
      </span>
      <span className="absolute inset-x-0 bottom-2 flex justify-center gap-1">
        {Array.from({ length: dots }, (_, dot) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: positional dots
            key={dot}
            className={cn(
              "h-1.25 rounded-full transition-[width]",
              dot === active ? "w-3.5 bg-document-foreground" : "w-1.25 bg-document-foreground/28",
            )}
          />
        ))}
      </span>
    </>
  );
}
