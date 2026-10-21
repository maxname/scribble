import { describe, expect, it } from "vitest";
import { DEFAULT_STYLE } from "../canvas/style";
import { detectFormat, formatOfFile } from "./detect";
import { parseMermaid } from "./mermaid";
import type { Diagram } from "./model";
import { diagramToNodes, shapeNames } from "./to-nodes";

const code = `flowchart LR
  subgraph etl [ETL]
    af[Airflow] --> pg[(Postgres)]
  end
  pg -.->|replicate| ch[(ClickHouse)]`;

describe("diagramToNodes", () => {
  it("lays out, frames, puts subgraphs in containers and connects on the grid", () => {
    let n = 0;
    const out = diagramToNodes(parseMermaid(code), {
      direction: "LR",
      colors: "source",
      style: DEFAULT_STYLE,
      frame: "Mermaid",
      newId: () => `id${++n}`,
    });
    const frames = out.nodes.filter((x) => x.node.type === "frame");
    expect(frames.map((f) => f.node.text)).toEqual(["Mermaid"]);
    expect(out.frameId).toBe(frames[0]?.id);
    const containers = out.nodes.filter((x) => x.node.type === "container");
    expect(containers.map((c) => c.node.text)).toEqual(["ETL"]);
    expect(containers[0]?.node).toMatchObject({
      parent: out.frameId,
      container: { layout: "free", zone: "none", border: "solid", fill: true },
    });
    const blocks = out.nodes.filter(
      (x) => x.node.type !== "frame" && x.node.type !== "container" && x.node.type !== "line",
    );
    expect(blocks.map((b) => [b.node.text, b.node.type])).toEqual([
      ["Airflow", "rect"],
      ["Postgres", "shape"],
      ["ClickHouse", "shape"],
    ]);
    // Inside the ETL container / the outer frame.
    expect((blocks[0]?.node as { parent?: string } | undefined)?.parent).toBe(containers[0]?.id);
    expect((blocks[2]?.node as { parent?: string } | undefined)?.parent).toBe(out.frameId);
    for (const b of blocks) {
      const { x, y, width, height } = b.node as {
        x: number;
        y: number;
        width: number;
        height: number;
      };
      expect([x, y, width, height].every((v) => v % 16 === 0)).toBe(true);
    }
    // Left to right: Airflow before Postgres before ClickHouse.
    const xs = blocks.map((b) => (b.node as { x: number }).x);
    expect(xs[0]).toBeLessThan(xs[1] as number);
    expect(xs[1]).toBeLessThan(xs[2] as number);
    const lines = out.nodes.filter((x) => x.node.type === "line");
    expect(lines[1]?.node).toMatchObject({
      text: "replicate",
      startBinding: { nodeId: blocks[1]?.id, side: null },
      endBinding: { nodeId: blocks[2]?.id, side: null },
      style: { strokeStyle: "dashed", endArrow: "arrow", routing: "orthogonal" },
    });
    expect(out.width).toBeGreaterThan(0);
  });

  it("keeps a subgraph's own colour from the source; the palette leaves the default", () => {
    const source = `flowchart LR
  subgraph prod [PROD]
    a[API]
  end
  subgraph dev [DEV]
    b[Тест]
  end
  style prod stroke:#2f8f5b`;
    const options = { direction: "LR" as const, style: DEFAULT_STYLE, frame: null };
    const kept = diagramToNodes(parseMermaid(source), { ...options, colors: "source" });
    const settings = (text: string, out: typeof kept) =>
      (out.nodes.find((x) => x.node.text === text)?.node as { container?: object } | undefined)
        ?.container;
    expect(settings("PROD", kept)).toMatchObject({ color: "#2f8f5b" });
    const palette = diagramToNodes(parseMermaid(source), { ...options, colors: "palette" });
    expect(settings("PROD", palette)).toEqual(settings("DEV", palette));
    // On the page itself (no frame asked for): no parent.
    expect(kept.nodes.find((x) => x.node.text === "PROD")?.node).not.toHaveProperty("parent");
  });

  it("nests subgraphs four containers deep at most", () => {
    const diagram: Diagram = {
      direction: "TB",
      nodes: [{ id: "n", label: "Блок", shape: "rect", box: "b6" }],
      edges: [],
      boxes: [1, 2, 3, 4, 5, 6].map((level) => ({
        id: `b${level}`,
        label: `Уровень ${level}`,
        frame: true,
        ...(level > 1 && { parent: `b${level - 1}` }),
      })),
      errors: [],
    };
    const out = diagramToNodes(diagram, {
      direction: "TB",
      colors: "source",
      style: DEFAULT_STYLE,
      frame: "Схема",
      newId: (() => {
        let n = 0;
        return () => `id${++n}`;
      })(),
    });
    const idOf = (text: string) => out.nodes.find((x) => x.node.text === text)?.id;
    const parentOf = (text: string) =>
      (out.nodes.find((x) => x.node.text === text)?.node as { parent?: string } | undefined)
        ?.parent;
    expect(parentOf("Уровень 1")).toBe(out.frameId);
    expect(parentOf("Уровень 4")).toBe(idOf("Уровень 3"));
    // Levels 5 and 6 stand beside level 4, in level 3.
    expect(parentOf("Уровень 5")).toBe(idOf("Уровень 3"));
    expect(parentOf("Уровень 6")).toBe(idOf("Уровень 3"));
    expect(parentOf("Блок")).toBe(idOf("Уровень 6"));
  });

  it("names the forms used", () => {
    expect(shapeNames(parseMermaid(code))).toEqual(["процесс", "база данных"]);
  });
});

describe("detectFormat", () => {
  it("tells the formats apart", () => {
    expect(detectFormat("flowchart LR\n a-->b")).toBe("mermaid");
    expect(detectFormat("%% c\ngraph TD")).toBe("mermaid");
    expect(detectFormat("@startuml\n@enduml")).toBe("plantuml");
    expect(detectFormat('<?xml version="1.0"?>\n<mxfile>')).toBe("drawio");
    expect(detectFormat("hello")).toBeNull();
    expect(formatOfFile("infra-map.drawio")).toBe("drawio");
    expect(formatOfFile("a.puml")).toBe("plantuml");
  });
});
