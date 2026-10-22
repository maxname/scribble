import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addNode, readNodes } from "./doc";
import { frameTree } from "./frames";
import {
  compareSteps,
  frameSteps,
  lineStepPlace,
  nextStep,
  parseStep,
  parseSteps,
  STEP_GAP,
  STEP_RADIUS,
  stepRows,
} from "./steps";

describe("steps", () => {
  it("reads numbers with an optional letter and orders them", () => {
    expect(parseStep(" 3A ")).toBe("3a");
    expect(parseStep("шаг")).toBeNull();
    expect(["10", "3a", "2", "3"].sort(compareSteps)).toEqual(["2", "3", "3a", "10"]);
    expect(nextStep(["1", "3a", "2"])).toBe("4");
    expect(parseSteps({ descriptions: { "1": "Клиент", x: "нет", "2": "" } })).toEqual({
      descriptions: { "1": "Клиент" },
    });
  });

  it("gathers the steps on the list's frame, each once", () => {
    const doc = new Y.Doc();
    const box = { x: 0, y: 0, width: 100, height: 50 };
    addNode(doc, { type: "frame", ...box, width: 800, height: 600 }, "f");
    addNode(doc, { type: "rect", ...box, parent: "f", step: "2" }, "a");
    addNode(doc, { type: "rect", ...box, x: 300, parent: "f" }, "b");
    addNode(doc, { type: "rect", ...box, x: 2000, step: "9" }, "outside");
    addNode(
      doc,
      {
        type: "line",
        x1: 50,
        y1: 25,
        x2: 350,
        y2: 25,
        startBinding: { nodeId: "a", side: null },
        endBinding: { nodeId: "b", side: null },
        step: "1",
      },
      "l",
    );
    addNode(
      doc,
      { type: "steps", ...box, y: 500, parent: "f", steps: { descriptions: { "1": "Старт" } } },
      "list",
    );
    const nodes = readNodes(doc);
    const list = nodes.find((node) => node.id === "list") as (typeof nodes)[number];
    const steps = frameSteps(list, nodes, frameTree(nodes));
    expect(steps).toEqual(["1", "2"]);
    expect(stepRows({ descriptions: { "1": "Старт" } }, steps)).toEqual([
      { step: "1", text: "Старт" },
      { step: "2", text: "" },
    ]);
  });
});

describe("a line's step marker", () => {
  const off = STEP_GAP + STEP_RADIUS;
  it("stands above a level run and left of an upright one", () => {
    // Either way along the line.
    expect(lineStepPlace({ x: 0, y: 0 }, { x: 0, y: 1 })).toEqual({ x: 0, y: -off });
    expect(lineStepPlace({ x: 0, y: 0 }, { x: 0, y: -1 })).toEqual({ x: 0, y: -off });
    expect(lineStepPlace({ x: 0, y: 0 }, { x: -1, y: 0 })).toEqual({ x: -off, y: 0 });
    expect(lineStepPlace({ x: 0, y: 0 }, { x: 1, y: 0 })).toEqual({ x: -off, y: 0 });
  });
  it("clears what is round the point (a label's patch)", () => {
    expect(lineStepPlace({ x: 10, y: 10 }, { x: 0, y: 1 }, 9)).toEqual({ x: 10, y: 10 - 9 - off });
  });
});
