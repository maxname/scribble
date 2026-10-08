import type { PagePreview, PreviewShape } from "@shared/preview";
import { cn } from "cn";

// Where the thumbnail goes: a project card, a «Недавние» card or a list row.
type Size = "card" | "recent" | "row";

const FRAME = { fill: "#ffffff", stroke: "#ddd8d5" };

// A white sheet on the canvas tone with the first page's shapes drawn to
// fit (print colours, like the canvas). Empty pages show a blank sheet.
export function ProjectPreview({
  preview,
  size,
  className,
}: {
  preview: PagePreview | null;
  size: Size;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "relative shrink-0 overflow-hidden bg-canvas",
        size === "card" &&
          "h-32 border-b bg-[radial-gradient(color-mix(in_oklab,var(--foreground)_12%,transparent)_1px,transparent_1.2px)] bg-size-[12px_12px]",
        size === "recent" && "h-14 w-21 rounded-[7px]",
        size === "row" && "h-7.5 w-11 rounded-[5px]",
        className,
      )}
    >
      <div
        className={cn(
          "absolute bottom-0 bg-white shadow-[0_0_0_1px_rgb(40_33_29/0.08)]",
          size === "card" &&
            "inset-x-[18%] top-4.5 rounded-t-[3px] shadow-[0_0_0_1px_rgb(40_33_29/0.08),0_2px_6px_rgb(40_33_29/0.06)]",
          size === "recent" && "inset-x-2.5 top-2 rounded-t-[2px]",
          size === "row" && "inset-x-1.5 top-1.25",
        )}
      >
        {preview && <PreviewShapes preview={preview} size={size} />}
      </div>
    </div>
  );
}

function PreviewShapes({ preview, size }: { preview: PagePreview; size: Size }) {
  // Content in a 100-high box, padded so shapes don't touch the sheet edge.
  const height = 100;
  const width = preview.aspect * height;
  const pad = 0.06 * Math.max(width, height);
  return (
    <svg
      aria-hidden="true"
      className="absolute inset-0 size-full"
      viewBox={`${-pad} ${-pad} ${width + 2 * pad} ${height + 2 * pad}`}
      preserveAspectRatio="xMidYMin meet"
    >
      {preview.shapes.map((shape, index) => (
        <Shape
          // biome-ignore lint/suspicious/noArrayIndexKey: a static drawing
          key={index}
          shape={shape}
          width={width}
          height={height}
          // Rows are too small for outlines: shapes become soft blocks.
          solid={size === "row"}
        />
      ))}
    </svg>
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
