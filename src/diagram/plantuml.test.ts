import { describe, expect, it } from "vitest";
import { parsePlantUml } from "./plantuml";

describe("parsePlantUml", () => {
  it("reads elements, aliases, components in arrows and labels", () => {
    const d = parsePlantUml(`@startuml
node "Airflow + dbt" as af
database "Postgres Pro" as pg
database "ClickHouse" as ch
af -> pg : load
pg --> ch : replicate
ch -> [BI Insight]
@enduml`);
    expect(d.errors).toEqual([]);
    expect(d.nodes.map((n) => [n.id, n.label, n.shape])).toEqual([
      ["af", "Airflow + dbt", "server"],
      ["pg", "Postgres Pro", "database"],
      ["ch", "ClickHouse", "database"],
      ["BI Insight", "BI Insight", "rect"],
    ]);
    expect(d.edges).toEqual([
      { from: "af", to: "pg", endArrow: true, label: "load" },
      { from: "pg", to: "ch", endArrow: true, label: "replicate" },
      { from: "ch", to: "BI Insight", endArrow: true },
    ]);
  });

  it("knows dotted, directed and coloured arrows and packages", () => {
    const d = parsePlantUml(`left to right direction
package "Контур PROD" {
  actor Пользователь as u
  [Nginx] as ng
}
u ..> ng
ng -up-> [API]
ng -[#red]-> [API]`);
    expect(d.errors).toEqual([]);
    expect(d.direction).toBe("LR");
    expect(d.boxes).toEqual([{ id: "box:1", label: "Контур PROD", frame: true }]);
    expect(d.nodes.find((n) => n.id === "u")).toMatchObject({ shape: "user", box: "box:1" });
    expect(d.edges[0]).toMatchObject({ from: "u", to: "ng", dashed: true, endArrow: true });
    expect(d.edges).toHaveLength(3);
  });

  it("reports an unknown arrow with its line", () => {
    const d = parsePlantUml(`@startuml
database "Postgres Pro" as pg
database "ClickHouse" as ch
pg -->> ch : replicate
@enduml`);
    expect(d.errors[0]).toMatchObject({ line: 4, message: "Строка 4: неизвестная стрелка «-->>»" });
  });
});
