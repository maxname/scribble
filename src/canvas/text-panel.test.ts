import { describe, expect, it } from "vitest";
import { followsDiagram, type TextPanel, textFooter, typeText } from "./text-panel";

const failedImport: TextPanel = {
  draft: "@startuml\nA -> \n@enduml",
  errors: [{ line: 2, message: "Не хватает участника" }],
  importing: true,
};

describe("the text panel", () => {
  it("drops a failed import's errors as soon as the draft changes", () => {
    const read = () => [{ line: 1, message: "never called" }];
    const fixed = typeText(failedImport, "@startuml\nA -> B\n@enduml", read);
    expect(fixed.errors).toEqual([]);
    expect(fixed.draft).toBe("@startuml\nA -> B\n@enduml");
    expect(textFooter(fixed)).toEqual({ error: null, replace: true });
  });

  it("keeps «Заменить сценарий» beside an import's error", () => {
    expect(textFooter(failedImport)).toEqual({
      error: "Строка 2: Не хватает участника",
      replace: true,
    });
  });

  it("reads the diagram's own text back at once", () => {
    const panel: TextPanel = { draft: "", errors: [], importing: false };
    const typed = typeText(panel, "sequenceDiagram\nA->>", () => [
      { line: 2, message: "Нет получателя" },
      { line: 3, message: "Ещё" },
    ]);
    expect(textFooter(typed)).toEqual({
      error: "Строка 2: Нет получателя · ещё 1",
      replace: false,
    });
    // Read-only: nothing is read back.
    expect(typeText(panel, "x", null).errors).toEqual([]);
  });

  it("does not replace an import being typed with the diagram's text", () => {
    // Typing a fixed import clears its errors: that must not bring the
    // diagram's Mermaid back over the PlantUML draft.
    expect(followsDiagram(true, 0, false)).toBe(false);
    expect(followsDiagram(false, 0, true)).toBe(true);
    expect(followsDiagram(false, 1, true)).toBe(false);
    expect(followsDiagram(false, 1, false)).toBe(true);
  });
});
