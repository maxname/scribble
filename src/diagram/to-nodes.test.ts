import { describe, expect, it } from "vitest";
import { DEFAULT_STYLE } from "../canvas/style";
import { detectFormat, formatOfFile } from "./detect";
import { parseMermaid } from "./mermaid";
import { diagramToNodes, shapeNames } from "./to-nodes";

const code = `flowchart LR
  subgraph etl [ETL]
    af[Airflow] --> pg[(Postgres)]
  end
  pg -.->|replicate| ch[(ClickHouse)]`;

describe("diagramToNodes", () => {
  it("lays out, frames and connects on the grid", () => {
    let n = 0;
    const out = diagramToNodes(parseMermaid(code), {
      direction: "LR",
      colors: "source",
      style: DEFAULT_STYLE,
      frame: "Mermaid",
      newId: () => `id${++n}`,
    });
    const frames = out.nodes.filter((x) => x.node.type === "frame");
    expect(frames.map((f) => f.node.text)).toEqual(["Mermaid", "ETL"]);
    expect(out.frameId).toBe(frames[0]?.id);
    const blocks = out.nodes.filter((x) => x.node.type !== "frame" && x.node.type !== "line");
    expect(blocks.map((b) => [b.node.text, b.node.type])).toEqual([
      ["Airflow", "rect"],
      ["Postgres", "shape"],
      ["ClickHouse", "shape"],
    ]);
    // Inside the ETL frame / the outer frame.
    expect((blocks[0]?.node as { parent?: string } | undefined)?.parent).toBe(frames[1]?.id);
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
