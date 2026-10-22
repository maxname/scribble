// Smoke tests: signing in, opening a project's canvas, drawing on it, and
// the helpers later scenario tests build on (more clients, roles).

import { signInThroughKeycloak } from "./support/auth.ts";
import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

test.describe("signed out", () => {
  test.use({ user: null });

  test("signing in through Keycloak lands on Home", async ({ page }) => {
    await signInThroughKeycloak(page, "dev");
    await expect(page.getByRole("heading", { name: "Проекты", level: 1 })).toBeVisible();
  });
});

test("a saved sign-in opens Home", { tag: "@layout" }, async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Проекты", level: 1 })).toBeVisible();
});

test("a new project opens on its canvas", async ({ page, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id);
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}/pages/${project.pageId}`));
  await expect(canvas.surface).toBeVisible();
  await canvas.expectEditable();
  await expect(canvas.emptyNote).toBeVisible();
});

test("a rectangle drawn with R shows in «Структура страницы»", async ({ page, createProject }) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.drawRect();
  await expect(canvas.layer("Прямоугольник")).toHaveCount(1);
  await expect(canvas.emptyNote).toBeHidden();
});

test("«Структура страницы» draws the design's 13px glyphs, violet when selected", async ({
  page,
  createProject,
}) => {
  const project = await createProject();
  const canvas = await openPage(page, project.id, project.pageId);
  await canvas.drawFrame();
  const frame = canvas.layers.locator('li[data-kind="frame"]');
  // A thin «#» (the frame tool's), not Tabler's crop-marks frame.
  const glyph = frame.locator("svg.tabler-icon-outline-frame");
  await expect(glyph).toHaveCount(1);
  expect((await glyph.boundingBox())?.width).toBeCloseTo(13, 0);
  const colour = () => glyph.evaluate((svg) => getComputedStyle(svg).color);
  await canvas.layer("Фрейм 1").click();
  await expect(frame.getByRole("button", { pressed: true })).toHaveCount(1);
  await expect.poll(colour).toBe("rgb(109, 40, 217)"); // --ring
  // Another node selected: the frame's glyph is muted again.
  await canvas.drawRect();
  await expect(frame.getByRole("button", { pressed: true })).toHaveCount(0);
  await expect.poll(colour).toBe("rgb(112, 103, 98)"); // --muted-foreground
  // The section folds and unfolds by its header (chevron right / down).
  const section = page.getByRole("button", { name: "Структура страницы", exact: true });
  await section.click();
  await expect(canvas.layers).toBeHidden();
  await section.click();
  await expect(canvas.layers).toBeVisible();
});

test("another client sees the rectangle", async ({ page, asUser, createProject }) => {
  const project = await createProject({ members: { editor: "editor" } });
  const mine = await openPage(page, project.id, project.pageId);
  const theirs = await openPage(await asUser("editor"), project.id, project.pageId);
  await theirs.expectEditable();
  await mine.drawRect();
  await expect(theirs.layer("Прямоугольник")).toHaveCount(1);
});

test("a viewer gets a read-only canvas", async ({ asUser, createProject }) => {
  const project = await createProject({ members: { viewer: "viewer" } });
  const canvas = await openPage(await asUser("viewer"), project.id, project.pageId);
  await canvas.expectReadOnly();
});
