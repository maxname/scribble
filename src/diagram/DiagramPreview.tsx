import { boundaryPoint, type StyledShape } from "@/canvas/connectors";
import { parseContainer } from "@/canvas/container";
import type { NewNode } from "@/canvas/doc";
import type { Point } from "@/canvas/geometry";
import { ShapeMarks } from "@/canvas/ShapeGlyph";
import { labelBelow, shapeDrawing } from "@/canvas/shapes";
import {
  DEFAULT_STYLE,
  type NodeStyle,
  resolveColor,
  resolveTextColor,
  toCss,
} from "@/canvas/style";
import { ellipsePath, parsePath, rectPath, type Subpath } from "@/canvas/svg-path";

const d = (paths: readonly Subpath[]) =>
  paths
    .map(
      (p) =>
        `M${p.points.map((q: Point) => `${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join("L")}${p.closed ? "Z" : ""}`,
    )
    .join("");

type Item = { id: string; node: NewNode };

function outline(node: Exclude<NewNode, { type: "line" | "shape" }>): Subpath[] {
  const { x, y, width: w, height: h } = node;
  switch (node.type) {
    case "ellipse":
      return parsePath(ellipsePath(x + w / 2, y + h / 2, w / 2, h / 2));
    case "triangle":
      return parsePath(`M${x + w / 2} ${y}L${x + w} ${y + h}H${x}Z`);
    default:
      return parsePath(
        rectPath(
          x,
          y,
          w,
          h,
          node.type === "frame" ? 4 : node.type === "container" ? 8 : (node.style?.radius ?? 0),
        ),
      );
  }
}

// The diagram as it will land (a drawing of the nodes, lines straight from
// border to border), fitted into the box.
export function DiagramPreview({ items }: { items: readonly Item[] }) {
  const blocks = items.filter(
    (i): i is { id: string; node: Exclude<NewNode, { type: "line" }> } => i.node.type !== "line",
  );
  if (blocks.length === 0) return null;
  const left = Math.min(...blocks.map((b) => b.node.x));
  const top = Math.min(...blocks.map((b) => b.node.y));
  const right = Math.max(...blocks.map((b) => b.node.x + b.node.width));
  const bottom = Math.max(
    ...blocks.map(
      (b) =>
        b.node.y +
        b.node.height +
        (b.node.type === "shape" && b.node.kind && labelBelow(b.node.kind) ? 28 : 0),
    ),
  );
  const pad = 16;
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const styled = (b: (typeof blocks)[number]) =>
    ({
      ...b.node,
      id: b.id,
      style: { ...DEFAULT_STYLE, ...b.node.style } as NodeStyle,
      text: b.node.text ?? "",
    }) as unknown as StyledShape;
  return (
    <svg
      viewBox={`${left - pad} ${top - pad} ${right - left + 2 * pad} ${bottom - top + 2 * pad}`}
      preserveAspectRatio="xMidYMid meet"
      className="size-full"
      role="img"
      aria-label="Предпросмотр диаграммы"
    >
      <defs>
        <marker
          id="dg-arrow"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M0 0L10 5L0 10z" fill="#57504b" />
        </marker>
      </defs>
      {blocks.map((b) => {
        const style = { ...DEFAULT_STYLE, ...b.node.style } as NodeStyle;
        // A container (a subgraph, a package): its colour, a faint tint inside.
        const container = b.node.type === "container" ? parseContainer(b.node.container) : null;
        const fill = container
          ? container.color
          : b.node.type === "frame"
            ? toCss(resolveColor(style.fillColor, false))
            : style.fillStyle === "none"
              ? "none"
              : toCss(resolveColor(style.fillColor, false));
        const stroke = container
          ? container.color
          : style.strokeStyle === "none"
            ? "none"
            : toCss(resolveColor(style.strokeColor, false));
        const textColor = toCss(resolveTextColor(style, false));
        const lines = (b.node.text ?? "").split("\n").slice(0, 3);
        const below = b.node.type === "shape" && b.node.kind && labelBelow(b.node.kind);
        const isFrame = b.node.type === "frame";
        const cx = b.node.x + b.node.width / 2;
        const cy = container
          ? b.node.y + 18
          : isFrame
            ? b.node.y - 6
            : below
              ? b.node.y + b.node.height + 16
              : b.node.y + b.node.height / 2;
        const corner = isFrame || container;
        return (
          <g key={b.id}>
            {b.node.type === "shape" ? (
              <ShapeMarks
                drawing={shapeDrawing(b.node.kind ?? "process", b.node)}
                fill={resolveColor(style.fillColor, false)}
                border={resolveColor(style.strokeColor, false)}
                strokeWidth={1.5}
              />
            ) : (
              <path
                d={d(outline(b.node))}
                fill={fill}
                fillOpacity={container ? (container.fill ? 0.07 : 0) : undefined}
                stroke={stroke}
                strokeWidth={1.5}
                strokeLinejoin="round"
              />
            )}
            {lines.map((line, i) => (
              <text
                // biome-ignore lint/suspicious/noArrayIndexKey: lines of a label
                key={i}
                x={container ? b.node.x + 16 : isFrame ? b.node.x : cx}
                y={cy + (i - (lines.length - 1) / 2) * 15}
                textAnchor={corner ? "start" : "middle"}
                dominantBaseline="middle"
                fontSize={corner ? 12 : 12.5}
                fontWeight={isFrame ? 500 : 600}
                fill={container ? "#3b3430" : isFrame ? "#706762" : textColor}
                fontFamily="IBM Plex Sans Variable, sans-serif"
              >
                {line.length > 26 ? `${line.slice(0, 25)}…` : line}
              </text>
            ))}
          </g>
        );
      })}
      {items.map(({ id, node }) => {
        if (node.type !== "line") return null;
        const a = node.startBinding && byId.get(node.startBinding.nodeId);
        const b = node.endBinding && byId.get(node.endBinding.nodeId);
        const from = a
          ? boundaryPoint(styled(a), { x: node.x2, y: node.y2 })
          : { x: node.x1, y: node.y1 };
        const to = b
          ? boundaryPoint(styled(b), { x: node.x1, y: node.y1 })
          : { x: node.x2, y: node.y2 };
        const style = { ...DEFAULT_STYLE, ...node.style } as NodeStyle;
        return (
          <line
            key={id}
            x1={from.x}
            y1={from.y}
            x2={to.x}
            y2={to.y}
            stroke="#57504b"
            strokeWidth={1.5}
            strokeDasharray={style.strokeStyle === "dashed" ? "5 4" : undefined}
            markerEnd={style.endArrow !== "none" ? "url(#dg-arrow)" : undefined}
            markerStart={style.startArrow !== "none" ? "url(#dg-arrow)" : undefined}
          />
        );
      })}
    </svg>
  );
}
