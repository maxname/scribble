import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Point } from "./geometry";
import { type ShapeCategory, type ShapeId, shapeDrawing, shapeInfo } from "./shapes";
import { ellipsePath, parsePath, rectPath, type Subpath } from "./svg-path";

// The library's colours per group (the design's sheet): fill and border.
const TINTS: Record<ShapeCategory, [string, string]> = {
  basic: ["#ffffff", "#57504b"],
  infra: ["#e6eefb", "#7fa0da"],
  network: ["#e3f2ea", "#6fb08c"],
  devices: ["#fdebdd", "#e39a62"],
  flow: ["#ffffff", "#57504b"],
};

const pathData = (paths: readonly Subpath[]) =>
  paths
    .map(
      (path) =>
        `M${path.points.map((p: Point) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join("L")}${path.closed ? "Z" : ""}`,
    )
    .join("");

// A small picture of a shape (library, quick insert, the form field), drawn
// from the same outline as the canvas, in its usual proportions inside
// `width` × `height`. `mono`: an outline in the current colour (toolbar).
export function ShapeGlyph({
  id,
  width,
  height,
  mono = false,
  className,
}: {
  id: ShapeId;
  width: number;
  height: number;
  mono?: boolean;
  className?: string;
}) {
  const info = shapeInfo(id);
  const [sw, sh] = info.size;
  const stroke = mono ? 1.6 : 1.25;
  const scale = Math.min((width - stroke * 2) / sw, (height - stroke * 2) / sh);
  const box = {
    x: (width - sw * scale) / 2,
    y: (height - sh * scale) / 2,
    width: sw * scale,
    height: sh * scale,
  };
  let parts: Subpath[];
  let details: Subpath[] = [];
  let dots: { x: number; y: number; r: number }[] = [];
  if (id === "rect") {
    parts = parsePath(rectPath(box.x, box.y, box.width, box.height, 2));
  } else if (id === "ellipse") {
    parts = parsePath(
      ellipsePath(box.x + box.width / 2, box.y + box.height / 2, box.width / 2, box.height / 2),
    );
  } else if (id === "triangle") {
    parts = parsePath(
      `M${box.x + box.width / 2} ${box.y}L${box.x + box.width} ${box.y + box.height}H${box.x}Z`,
    );
  } else {
    const drawing = shapeDrawing(id, box);
    parts = drawing.parts;
    details = drawing.details;
    dots = drawing.dots.map((dot) => ({ ...dot, r: Math.max(0.8, dot.r * scale * 1.6) }));
  }
  const [fill, border] = TINTS[info.category];
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden
      className={className}
      style={{ display: "block", flex: "none", overflow: "visible" }}
    >
      <g
        fill={mono ? "none" : fill}
        stroke={mono ? "currentColor" : border}
        strokeWidth={stroke}
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        {parts.map((part, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts have no identity
          <path key={i} d={pathData([part])} />
        ))}
        {details.length > 0 && <path d={pathData(details)} fill="none" />}
        {dots.map((dot, i) => (
          <circle
            // biome-ignore lint/suspicious/noArrayIndexKey: dots have no identity
            key={i}
            cx={dot.x}
            cy={dot.y}
            r={dot.r}
            fill={mono ? "currentColor" : border}
            stroke="none"
          />
        ))}
      </g>
    </svg>
  );
}

// Shapes used lately (library, quick insert, form), newest first; this browser.
export const useRecentShapes = create<{ ids: ShapeId[]; add(id: ShapeId): void }>()(
  persist(
    (set) => ({
      ids: [],
      add: (id) =>
        set((state) => ({ ids: [id, ...state.ids.filter((other) => other !== id)].slice(0, 8) })),
    }),
    {
      name: "scribble-recent-shapes",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ ids }) => ({ ids }),
    },
  ),
);

// Where a shape dragged from the library is carried (its id).
export const SHAPE_DRAG_TYPE = "application/x-scribble-shape";
