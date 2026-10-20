import { describe, expect, it } from "vitest";
import { agentSystem } from "./prompt.ts";

describe("agentSystem", () => {
  it("teaches editors the edits block and keeps viewers read-only", () => {
    const editor = agentSystem("Страница «A».", true);
    expect(editor).toContain("<plan>");
    expect(editor).toContain("<edits step=");
    expect(editor).toContain("<ask step=");
    expect(editor).toContain('"op":"connect"');
    expect(editor).toContain('"type":"datamodel"');
    expect(editor).toContain('"ddl":"CREATE TABLE');
    expect(editor).toContain("автоматически получает новый фрейм");
    expect(editor).toContain("<page>\nСтраница «A».\n</page>");
    const viewer = agentSystem("Страница «A».", false);
    expect(viewer).not.toContain("<edits");
    expect(viewer).toContain("только на просмотр");
  });
});
