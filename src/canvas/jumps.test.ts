import { seededRandom } from "@shared/testing";
import { describe, expect, it } from "vitest";
import type { StyledLine, StyledShape } from "./connectors";
import type { StyledNode } from "./doc";
import { crossings, JUMP_CLEAR, JUMP_FADE, LineCrossings, lineGaps } from "./jumps";
import { DEFAULT_STYLE } from "./style";

const line = (id: string, patch: Partial<StyledLine>): StyledLine => ({
  id,
  type: "line",
  x1: 0,
  y1: 0,
  x2: 0,
  y2: 0,
  style: DEFAULT_STYLE,
  text: "",
  ...patch,
});

const horizontal = line("h", { x1: 0, y1: 50, x2: 200, y2: 50 });
const vertical = line("v", { x1: 100, y1: 0, x2: 100, y2: 200 });

describe("lineGaps", () => {
  it("breaks the lower line where the upper one crosses it", () => {
    const gaps = lineGaps([horizontal, vertical]);
    expect(gaps.get("h")).toEqual([
      {
        point: { x: 100, y: 50 },
        clear: DEFAULT_STYLE.strokeWidth / 2 + JUMP_CLEAR,
        half: DEFAULT_STYLE.strokeWidth / 2 + JUMP_CLEAR + JUMP_FADE,
      },
    ]);
    expect(gaps.has("v")).toBe(false);
  });

  it("leaves lines of one group whole where they cross (a bundle's runs and links)", () => {
    const group = (node: StyledNode) => (node.id === "x" ? undefined : "bundle");
    expect(lineGaps([horizontal, vertical], group).size).toBe(0);
    // Another group's line, or none, still fades it.
    const other = line("x", { x1: 150, y1: 0, x2: 150, y2: 200 });
    expect(lineGaps([horizontal, vertical, other], group).get("h")).toHaveLength(1);
    // Joining a group is a change: kept crossings are tested again.
    const crossings = new LineCrossings();
    expect(crossings.gaps([horizontal, vertical]).get("h")).toHaveLength(1);
    expect(crossings.gaps([horizontal, vertical], group).size).toBe(0);
    expect(crossings.gaps([horizontal, vertical]).get("h")).toHaveLength(1);
  });

  it("follows z-order", () => {
    const gaps = lineGaps([vertical, horizontal]);
    expect(gaps.get("v")?.[0]?.point).toEqual({ x: 100, y: 50 });
    expect(gaps.has("h")).toBe(false);
  });

  it("sizes the gap by the crossing line's width", () => {
    const thick = { ...vertical, style: { ...DEFAULT_STYLE, strokeWidth: 6 } };
    expect(lineGaps([horizontal, thick]).get("h")?.[0]).toMatchObject({
      clear: 3 + JUMP_CLEAR,
      half: 3 + JUMP_CLEAR + JUMP_FADE,
    });
  });

  it("ignores crossings near a line's ends and lines that only touch", () => {
    const nearEnd = line("e", { x1: 2, y1: 0, x2: 2, y2: 100 });
    const touching = line("t", { x1: 150, y1: 50, x2: 150, y2: 120 });
    expect(lineGaps([horizontal, nearEnd, touching]).has("h")).toBe(false);
  });

  it("ignores shapes and lines running along each other", () => {
    const rect: StyledShape = {
      id: "r",
      type: "rect",
      x: 90,
      y: 0,
      width: 20,
      height: 200,
      style: DEFAULT_STYLE,
      text: "",
    };
    const overlap = line("o", { x1: 50, y1: 50, x2: 300, y2: 50 });
    expect(lineGaps([horizontal, rect, overlap]).size).toBe(0);
  });

  it("finds every crossing of bent lines", () => {
    const zigzag = line("z", {
      x1: 50,
      y1: 0,
      x2: 150,
      y2: 0,
      points: [
        { x: 50, y: 100 },
        { x: 150, y: 100 },
      ],
    });
    expect(
      crossings(
        [
          { x: 0, y: 50 },
          { x: 200, y: 50 },
        ],
        [
          { x: 50, y: 0 },
          { x: 50, y: 100 },
          { x: 150, y: 100 },
          { x: 150, y: 0 },
        ],
      ),
    ).toEqual([
      { x: 50, y: 50 },
      { x: 150, y: 50 },
    ]);
    expect(lineGaps([horizontal, zigzag]).get("h")).toHaveLength(2);
  });

  it("finds the same gaps as comparing every pair of lines", () => {
    const next = seededRandom(11);
    const coord = (span: number) => Math.round(next() * span) * 16;
    for (const span of [20, 60, 400]) {
      // Straight, bent and right-angled lines on a grid (exact crossings,
      // shared tracks, touching ends), some long, varied widths.
      const lines = Array.from({ length: 160 }, (_, i) => {
        const x1 = coord(span);
        const y1 = coord(span);
        const long = next() < 0.05 ? 20 : 1;
        const x2 = x1 + (coord(12) - 96) * long;
        const y2 = y1 + (coord(12) - 96) * long;
        const kind = next();
        const points =
          kind < 0.4
            ? []
            : kind < 0.8
              ? [
                  { x: (x1 + x2) / 2, y: y1 },
                  { x: (x1 + x2) / 2, y: y2 },
                ]
              : [{ x: coord(span), y: coord(span) }];
        return line(`l${i}`, {
          x1,
          y1,
          x2,
          y2,
          points,
          style: { ...DEFAULT_STYLE, strokeWidth: 1 + Math.floor(next() * 4) },
        });
      });
      const expected = new Map<string, unknown[]>();
      lines.forEach((lower, i) => {
        const found = lines
          .slice(i + 1)
          .flatMap((upper) => lineGaps([lower, upper]).get(lower.id) ?? []);
        if (found.length > 0) expected.set(lower.id, found);
      });
      expect(expected.size).toBeGreaterThan(10);
      expect(lineGaps(lines)).toEqual(expected);
    }
  });

  // Every pair's gaps on their own, in z-order (what `lineGaps` must match).
  const pairwise = (lines: readonly StyledLine[]) => {
    const expected = new Map<string, unknown[]>();
    lines.forEach((lower, i) => {
      const found = lines
        .slice(i + 1)
        .flatMap((upper) => lineGaps([lower, upper]).get(lower.id) ?? []);
      if (found.length > 0) expected.set(lower.id, found);
    });
    return expected;
  };

  it("finds the same gaps among long lines whose extents all overlap", () => {
    const next = seededRandom(5);
    // Long, almost parallel lines across one band (every extent meets every
    // other, the index can rule nothing out), a few crossing the others,
    // and short ones scattered in and round the band.
    const lines = Array.from({ length: 240 }, (_, i) => {
      if (i % 3 === 0) {
        const x = Math.round(next() * 5000);
        const y = Math.round(next() * 400) - 100;
        return line(`s${i}`, { x1: x, y1: y, x2: x + 48, y2: y + 96 });
      }
      const tilt = i % 20 === 1 ? -150 : 100;
      return line(`l${i}`, {
        x1: 0,
        y1: i * 0.25,
        x2: 5000,
        y2: tilt + i * 0.25,
        points: i % 7 === 0 ? [{ x: 2500, y: 40 + i * 0.25 }] : [],
      });
    });
    const expected = pairwise(lines);
    expect(expected.size).toBeGreaterThan(10);
    expect(lineGaps(lines)).toEqual(expected);
  });
});

describe("LineCrossings", () => {
  // Gaps in their order (Map equality does not look at it).
  const listed = (gaps: Map<string, unknown>) => [...gaps];
  const pairwise = (nodes: readonly StyledNode[]) => {
    const lines = nodes.filter((node): node is StyledLine => node.type === "line");
    const expected = new Map<string, unknown[]>();
    lines.forEach((lower, i) => {
      const found = lines
        .slice(i + 1)
        .flatMap((upper) => lineGaps([lower, upper]).get(lower.id) ?? []);
      if (found.length > 0) expected.set(lower.id, found);
    });
    return expected;
  };

  it("gives the same gaps as found afresh after any changes", () => {
    for (const seed of [3, 4, 9]) {
      const next = seededRandom(seed);
      const coord = (span: number) => Math.round(next() * span) * 16;
      const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
      const width = () => ({ ...DEFAULT_STYLE, strokeWidth: 1 + Math.floor(next() * 4) });
      let made = 0;
      // Long, almost parallel lines across one band (extents all meet), and
      // short straight, right-angled and bent ones on the grid round it.
      const fresh = (): StyledLine => {
        const id = `l${made++}`;
        const kind = next();
        if (kind < 0.3) {
          const y = Math.round(next() * 64) * 0.25;
          const tilt = next() < 0.1 ? -120 : 100;
          return line(id, { x1: 0, y1: y, x2: 4000, y2: y + tilt, style: width() });
        }
        const x1 = coord(40);
        const y1 = coord(40) - 200;
        const x2 = x1 + coord(12) - 96;
        const y2 = y1 + coord(12) - 96;
        const points =
          kind < 0.6
            ? []
            : kind < 0.85
              ? [
                  { x: (x1 + x2) / 2, y: y1 },
                  { x: (x1 + x2) / 2, y: y2 },
                ]
              : [{ x: coord(40), y: coord(40) - 200 }];
        return line(id, { x1, y1, x2, y2, points, style: width() });
      };
      const moved = (node: StyledLine, dx: number, dy: number): StyledLine => ({
        ...node,
        x1: node.x1 + dx,
        y1: node.y1 + dy,
        x2: node.x2 + dx,
        y2: node.y2 + dy,
        points: node.points?.map((p) => ({ x: p.x + dx, y: p.y + dy })),
      });
      const rect: StyledShape = {
        id: "r",
        type: "rect",
        x: 0,
        y: 0,
        width: 4000,
        height: 120,
        style: DEFAULT_STYLE,
        text: "",
      };
      let nodes: StyledNode[] = [...Array.from({ length: 90 }, fresh), rect];
      const index = new LineCrossings();
      let crossed = 0;
      for (let step = 0; step < 160; step++) {
        const lines = nodes.filter((node): node is StyledLine => node.type === "line");
        const at = Math.floor(next() * nodes.length);
        const target = pick(lines);
        const replace = (node: StyledNode) => {
          nodes = nodes.map((other) => (other.id === node.id ? node : other));
        };
        switch (Math.floor(next() * 10)) {
          case 0:
          case 1:
            // One line moved (a drag), now and then onto the band or back.
            replace(moved(target, coord(4) - 32, next() < 0.2 ? 200 : coord(4) - 32));
            break;
          case 2:
            // The same path in a new object (routed again), or its width.
            replace(next() < 0.5 ? { ...target } : { ...target, style: width() });
            break;
          case 3:
            nodes.splice(at, 0, fresh());
            break;
          case 4:
            nodes = nodes.filter((node) => node !== target);
            break;
          case 5: {
            // One line to another place in the z-order.
            nodes = nodes.filter((node) => node !== target);
            nodes.splice(at, 0, target);
            break;
          }
          case 6:
            nodes = nodes.toReversed();
            break;
          case 7: {
            // Many lines at once (a frame moved): more than are tested one by one.
            const many = new Set(lines.filter(() => next() < 0.5).map((node) => node.id));
            const dx = coord(4) - 32;
            nodes = nodes.map((node) =>
              node.type === "line" && many.has(node.id) ? moved(node, dx, 0) : node,
            );
            break;
          }
          case 8: {
            // Two lines swap places in the z-order.
            const other = pick(lines);
            nodes = nodes.map((node) => (node === target ? other : node === other ? target : node));
            break;
          }
          default:
            // Nothing changed (a sync for something else).
            break;
        }
        const gaps = index.gaps(nodes);
        expect(listed(gaps)).toEqual(listed(lineGaps(nodes)));
        if (step % 20 === 0) {
          expect(gaps).toEqual(pairwise(nodes));
        }
        crossed += gaps.size;
      }
      expect(crossed).toBeGreaterThan(400);
    }
  });

  it("puts together again only the gaps whose crossings changed", () => {
    const rows = [0, 1, 2, 3].map((i) =>
      line(`h${i}`, { x1: 0, y1: 50 + i * 50, x2: 400, y2: 50 + i * 50 }),
    );
    const columns = [0, 1, 2, 3].map((i) =>
      line(`v${i}`, { x1: 50 + i * 100, y1: 0, x2: 50 + i * 100, y2: 400 }),
    );
    const short = line("s", { x1: 380, y1: 40, x2: 380, y2: 60 });
    const far = line("f", { x1: 2000, y1: 0, x2: 2100, y2: 100 });
    const index = new LineCrossings();
    const before = index.gaps([...rows, ...columns, short, far]);
    expect(before.get("h0")).toHaveLength(5);
    // Moved from the first row to the third: only those rows' gaps are new.
    const after = index.gaps([
      ...rows,
      ...columns,
      { ...short, x1: 390, x2: 390, y1: 140, y2: 160 },
      { ...far, x1: 2016 },
    ]);
    expect(after.get("h0")).toHaveLength(4);
    expect(after.get("h2")).toHaveLength(5);
    for (const id of ["h1", "h3"]) {
      expect(after.get(id)).toBe(before.get(id));
    }
  });

  it("keeps lines with the same id apart", () => {
    const twice = line("h", { x1: 0, y1: 60, x2: 200, y2: 60 });
    const nodes = [horizontal, twice, vertical];
    const index = new LineCrossings();
    index.gaps([vertical]);
    expect(listed(index.gaps(nodes))).toEqual(listed(lineGaps(nodes)));
    expect(index.gaps(nodes).get("h")).toEqual([
      {
        point: { x: 100, y: 60 },
        clear: DEFAULT_STYLE.strokeWidth / 2 + JUMP_CLEAR,
        half: DEFAULT_STYLE.strokeWidth / 2 + JUMP_CLEAR + JUMP_FADE,
      },
    ]);
  });
});
