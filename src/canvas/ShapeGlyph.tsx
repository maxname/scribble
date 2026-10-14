import { useId } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Point } from "./geometry";
import {
  type ShapeCategory,
  type ShapeDrawing,
  type ShapeId,
  shapeDrawing,
  shapeInfo,
  shapeTones,
} from "./shapes";
import { toCss } from "./style";
import { ellipsePath, parsePath, rectPath, type Subpath } from "./svg-path";

// The library's colours per group (the design's sheet): fill and border.
const TINTS: Record<ShapeCategory, [number, number]> = {
  basic: [0xffffff, 0x57504b],
  infra: [0xe6eefb, 0x7fa0da],
  network: [0xe3f2ea, 0x6fb08c],
  devices: [0xfdebdd, 0xe39a62],
  flow: [0xffffff, 0x57504b],
};

const pathData = (paths: readonly Subpath[]) =>
  paths
    .map(
      (path) =>
        `M${path.points.map((p: Point) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join("L")}${path.closed ? "Z" : ""}`,
    )
    .join("");

// A shape's drawing as SVG, coloured as on the canvas (`fill` and `border`
// as 0xrrggbb, the face tones made from them); `mono`: outlines only, in
// the current colour.
export function ShapeMarks({
  drawing,
  fill,
  border,
  strokeWidth,
  mono = false,
  shadow = true,
}: {
  drawing: ShapeDrawing;
  fill: number;
  border: number;
  strokeWidth: number;
  mono?: boolean;
  shadow?: boolean;
}) {
  const gradient = `shape-${useId().replace(/[^\w-]/g, "")}`;
  const tones = shapeTones(fill, border);
  const ground = drawing.shadow;
  return (
    <g strokeLinejoin="round" strokeLinecap="round">
      {!mono && (
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={toCss(tones.top)} />
            <stop offset="1" stopColor={toCss(fill)} />
          </linearGradient>
        </defs>
      )}
      {!mono && shadow && (
        <ellipse
          cx={ground.x}
          cy={ground.y}
          rx={ground.rx}
          ry={ground.ry}
          fill="#28211d"
          opacity={0.07}
        />
      )}
      {drawing.marks.map((mark, i) => {
        const stroke = mark.stroke ?? "border";
        if (mono && stroke === "white") return null;
        const fillCss = !mark.fill
          ? "none"
          : mono
            ? mark.fill === "border"
              ? "currentColor"
              : "none"
            : mark.fill === "fill" && mark.gradient
              ? `url(#${gradient})`
              : toCss(tones[mark.fill]);
        const strokeCss =
          stroke === "none"
            ? "none"
            : mono
              ? "currentColor"
              : stroke === "white"
                ? "#ffffff"
                : toCss(border);
        return (
          <path
            // biome-ignore lint/suspicious/noArrayIndexKey: marks have no identity
            key={i}
            d={pathData(mark.paths)}
            fill={fillCss}
            stroke={strokeCss}
            strokeOpacity={mark.alpha ?? 1}
            strokeWidth={strokeWidth * (mark.width ?? 1)}
          />
        );
      })}
    </g>
  );
}

// A small picture of a shape (library, quick insert, the form field), drawn
// like the canvas, in its usual proportions inside `width` × `height`.
// `mono`: an outline in the current colour (toolbar).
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
  const basic = (d: string): ShapeDrawing => ({
    marks: [{ paths: parsePath(d), fill: "fill", body: true }],
    shadow: { x: 0, y: 0, rx: 0, ry: 0 },
  });
  const drawing =
    id === "rect"
      ? basic(rectPath(box.x, box.y, box.width, box.height, 2))
      : id === "ellipse"
        ? basic(
            ellipsePath(
              box.x + box.width / 2,
              box.y + box.height / 2,
              box.width / 2,
              box.height / 2,
            ),
          )
        : id === "triangle"
          ? basic(
              `M${box.x + box.width / 2} ${box.y}L${box.x + box.width} ${box.y + box.height}H${box.x}Z`,
            )
          : shapeDrawing(id, box);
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
      <ShapeMarks
        drawing={drawing}
        fill={fill}
        border={border}
        strokeWidth={stroke}
        mono={mono}
        shadow={info.category !== "basic"}
      />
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
