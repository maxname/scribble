import { describe, expect, it } from "vitest";
import { decisionLabel, FLOW_INFO, flowStyle, isFlowKind } from "./flow";

describe("flowcharts", () => {
  it("labels a decision's ways out «да», then «нет»", () => {
    expect(decisionLabel([])).toBe("да");
    expect(decisionLabel(["Да"])).toBe("нет");
    expect(decisionLabel(["нет"])).toBe("да");
    expect(decisionLabel(["да", "нет"])).toBeNull();
  });

  it("knows its kinds and their look", () => {
    expect(isFlowKind("decision")).toBe(true);
    expect(isFlowKind("database")).toBe(false);
    expect(flowStyle("decision")).toMatchObject({
      fillColor: FLOW_INFO.decision.tone.fill,
      strokeWidth: 1.5,
      bold: true,
    });
  });
});
