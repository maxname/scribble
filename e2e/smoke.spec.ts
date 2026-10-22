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
