// A sheet where a bus once went wrong (test data, pure, as stored): a block
// «Источник» in a tall column «Опора» with six links to blocks in three
// rectangles stacked on its left — «Dev», «Test», «Prod», drawn as plain
// blocks round their blocks, the way people draw contours —, other blocks in
// those columns and in «Внешние» further left. Measured from a real page
// (names made up): the links leave the block's left side and come into
// their blocks' right sides. Shared by bundle.test.ts and the browser test
// gathering them (e2e/bus-fixture.spec.ts).

type Fields = Record<string, unknown> & { id: string; type: string };

// The six links, by target, in z-order.
export const BUS_TARGETS = ["db1", "db2", "db3", "db4", "db5", "db6"] as const;
export const BUS_SOURCE = "source";
export const BUS_FRAME = "sheet";
// The rectangles holding the targets.
export const BUS_CONTOURS = ["dev", "test", "prod"] as const;

const RECT = {
  strokeColor: "#c6c4bf",
  strokeWidth: 1,
  strokeStyle: "solid",
  fillColor: "paper",
  fillStyle: "solid",
  radius: 8,
  shadow: false,
  fontSize: 14,
  textAlign: "center",
  verticalAlign: "middle",
};
const CONTOUR = {
  ...RECT,
  strokeColor: "#7fa0da",
  fillColor: "#e6eefb",
  radius: 4,
  bold: true,
  textColor: "#1e3a6e",
  textAlign: "left",
  verticalAlign: "top",
};
const LINK = {
  strokeColor: "#9c9c0b",
  strokeWidth: 2,
  strokeStyle: "solid",
  routing: "orthogonal",
  startArrow: "none",
  endArrow: "triangle",
  fontFamily: "mono",
  fontSize: 14,
};

const box = (id: string, text: string, x: number, y: number, width = 144, height = 80) => ({
  id,
  type: "rect",
  x,
  y,
  width,
  height,
  text,
  parent: BUS_FRAME,
});

// The sheet's nodes in z-order; `gathered`: the six links already in a bus
// at «Источник» (its settings on the block, `bundle` on each link).
export function busFixture(gathered = false, mode: "bus" | "metro" = "bus"): Fields[] {
  const contour = (id: string, text: string, x: number, y: number, w: number, h: number) => ({
    ...box(id, text, x, y, w, h),
    ...CONTOUR,
  });
  const block = (id: string, text: string, x: number, y: number) => ({
    ...box(id, text, x, y),
    ...RECT,
  });
  const nodes: Fields[] = [
    {
      id: BUS_FRAME,
      type: "frame",
      x: 0,
      y: 0,
      width: 1136,
      height: 1568,
      text: "Смежные системы",
      strokeColor: "#ddd8d5",
      strokeWidth: 1,
      fillStyle: "solid",
      fillColor: "paper",
    },
    contour("dev", "Dev", 368, 96, 208, 496),
    contour("support", "Опора", 880, 96, 224, 1424),
    block("dep", "dep1", 912, 144),
    block("gate", "Шлюз", 912, 464),
    block("auth", "auth1", 912, 1232),
    {
      ...block(BUS_SOURCE, "Источник", 912, 800),
      ...(gathered && {
        bundle: { mode, groupBy: "contour", elbow: "rounded", radius: 10, weighted: false },
      }),
    },
    block("db2", "db2", 400, 480),
    block("db1", "db1", 400, 256),
    block("etl1", "etl1", 400, 144),
    contour("outer", "Внешние", 32, 96, 256, 480),
    { ...box("ext2", "Внешняя 2", 64, 432, 192, 112), ...RECT },
    { ...box("ext1", "Внешняя 1", 64, 144, 192, 112), ...RECT },
    { ...box("ext3", "Внешняя 3", 64, 288, 192, 112), ...RECT },
    block("etl2", "etl2", 400, 368),
    contour("test", "Test", 368, 624, 208, 384),
    block("db3", "db3", 400, 784),
    block("db4", "db4", 400, 896),
    block("etl3", "etl3", 400, 672),
    contour("prod", "Prod", 368, 1040, 208, 496),
    block("db5", "db5", 400, 1192),
    block("db6", "db6", 400, 1312),
    block("etl4", "etl4", 400, 1088),
    block("etl5", "etl5", 400, 1424),
  ];
  // Where the links were drawn from and to (as stored; a bundle routes them
  // anew).
  const order = [1, 0, 2, 3, 4, 5];
  BUS_TARGETS.forEach((target, i) => {
    const end = nodes.find((node) => node.id === target) as Fields;
    nodes.push({
      id: `link-${target}`,
      type: "line",
      x1: 912,
      y1: 840,
      x2: (end.x as number) + 144,
      y2: (end.y as number) + 40,
      startBinding: { nodeId: BUS_SOURCE, side: "left", order: order[i] },
      endBinding: { nodeId: target, side: "right", order: 0 },
      ...LINK,
      text: target === "db4" ? "JDBC" : "",
      ...(gathered && { bundle: BUS_SOURCE }),
    });
  });
  return nodes;
}
