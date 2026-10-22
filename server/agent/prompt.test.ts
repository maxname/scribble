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

  it("describes containers, wrapping, bundles and data models without contradicting itself", () => {
    const editor = agentSystem("Страница «A».", true);
    // Data models are the agent's to rewrite now.
    expect(editor).not.toContain("правятся только людьми");
    expect(editor).toContain('"ddl":"…"');
    expect(editor).toContain("«-- Связь:»");
    // Containers: what they hold, how deep, laid out by their layout; zones
    // and lanes are containers.
    expect(editor).toContain('"type":"container"');
    expect(editor).toContain("только блоки и контейнеры");
    expect(editor).toContain("до 4 контейнеров");
    expect(editor).toContain("Ряды и плитки ставит раскладка");
    expect(editor).toContain("Зоны безопасности и дорожки — тоже контейнеры");
    expect(editor).toContain('"op":"wrap"');
    // Frames stand on the page.
    expect(editor).toContain("Фреймы всегда на странице");
    expect(editor).not.toContain('"parent":"<id фрейма>"');
    // Bundles change the route only.
    expect(editor).toContain('"op":"bundle"');
    expect(editor).toContain("Пучок меняет только маршрут");
    const viewer = agentSystem("Страница «A».", false);
    expect(viewer).not.toContain('"op":"wrap"');
  });
});
