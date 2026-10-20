// The browser tab's title follows what is shown: Home, a project's page and
// the pages switched to, a project that cannot be opened, a missing route.

import { openPage } from "./support/canvas.ts";
import { expect, test } from "./support/fixtures.ts";

test("the title names the page and the project, and follows page switches", async ({
  page,
  createProject,
}) => {
  const project = await createProject({
    pages: [
      { name: "Контекст", nodes: [] },
      { name: "Развёртывание", nodes: [] },
    ],
  });
  await page.goto("/");
  await expect(page).toHaveTitle("Проекты — scribble");

  await openPage(page, project.id, project.pageId);
  await expect(page).toHaveTitle(`Контекст · ${project.name} — scribble`);

  await page
    .getByRole("navigation", { name: "Страницы" })
    .getByRole("link", { name: "Развёртывание", exact: true })
    .click();
  await expect(page).toHaveTitle(`Развёртывание · ${project.name} — scribble`);

  await page.goBack();
  await expect(page).toHaveTitle(`Контекст · ${project.name} — scribble`);

  // Home through its tab: the project's screen goes, Home's title comes.
  await page.getByRole("tab", { name: "Главная" }).click();
  await expect(page).toHaveTitle("Проекты — scribble");
});

test("a project that cannot be opened and a missing route say so", async ({ page }) => {
  await page.goto("/projects/00000000-0000-4000-8000-000000000000");
  await expect(page).toHaveTitle("Проект недоступен — scribble");

  await page.goto("/no-such-place");
  await expect(page).toHaveTitle("Страница не найдена — scribble");
});

test.describe("signed out", () => {
  test.use({ user: null });

  test("the sign-in screen is titled «Вход»", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
    await expect(page).toHaveTitle("Вход — scribble");
  });
});
