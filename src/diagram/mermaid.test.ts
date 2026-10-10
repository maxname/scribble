import { describe, expect, it } from "vitest";
import { parseMermaid } from "./mermaid";
import { diagramSummary } from "./model";

const sample = `flowchart LR
  src[Источники] --> sftp[SFTP]
  sftp --> af[Airflow + dbt]
  af --> pg[(Postgres Pro)]
  pg --> ch[(ClickHouse)]
  ch --> bi[BI Insight]
  kc{{Keycloak}} -.-> bi

  classDef etl fill:#E6EEFB,stroke:#7FA0DA
  class af,pg etl`;

describe("parseMermaid", () => {
  it("reads the design's example", () => {
    const d = parseMermaid(sample);
    expect(d.errors).toEqual([]);
    expect(d.direction).toBe("LR");
    expect(diagramSummary(d)).toBe("7 блоков, 6 связей");
    expect(d.nodes.find((n) => n.id === "pg")).toMatchObject({
      label: "Postgres Pro",
      shape: "database",
      fill: "#e6eefb",
      stroke: "#7fa0da",
    });
    expect(d.nodes.find((n) => n.id === "kc")?.shape).toBe("service");
    expect(d.edges.at(-1)).toMatchObject({ from: "kc", to: "bi", dashed: true, endArrow: true });
  });

  it("knows the link forms", () => {
    const d = parseMermaid(`graph TD
  a --- b
  b ==> c
  c -- yes --> d
  d -->|no| e
  e <--> f
  a & b --> g`);
    expect(d.errors).toEqual([]);
    expect(d.direction).toBe("TB");
    expect(d.edges.map((e) => [e.from, e.to, e.label ?? "", !!e.endArrow, !!e.startArrow])).toEqual(
      [
        ["a", "b", "", false, false],
        ["b", "c", "", true, false],
        ["c", "d", "yes", true, false],
        ["d", "e", "no", true, false],
        ["e", "f", "", true, true],
        ["a", "g", "", true, false],
        ["b", "g", "", true, false],
      ],
    );
    expect(d.edges[1]?.thick).toBe(true);
  });

  it("turns subgraphs into frames", () => {
    const d = parseMermaid(`flowchart TB
  subgraph prod [Контур PROD]
    a --> b
  end
  b --> c`);
    expect(d.boxes).toEqual([{ id: "sg:prod", label: "Контур PROD", frame: true }]);
    expect(d.nodes.map((n) => [n.id, n.box ?? null])).toEqual([
      ["a", "sg:prod"],
      ["b", "sg:prod"],
      ["c", null],
    ]);
  });

  it("reports what it cannot read, with the line", () => {
    expect(parseMermaid("sequenceDiagram\n a->>b: hi").errors[0]?.message).toBe(
      "Нужна схема flowchart",
    );
    const bad = parseMermaid("flowchart LR\n a -->> b");
    expect(bad.errors[0]).toMatchObject({
      line: 2,
      message: "Строка 2: неизвестная стрелка «-->>»",
    });
    expect(parseMermaid("flowchart LR\n a[open --> b").errors[0]?.message).toContain("не закрыта");
  });
});
