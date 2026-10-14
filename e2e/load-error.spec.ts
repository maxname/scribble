// A page list that fails to load (audit C8) shows an error with «Повторить»
// in the sidebar and the canvas area instead of loading for ever.

import { CanvasPage } from "./support/canvas.ts";
import { API_URL } from "./support/env.ts";
import { expect, test } from "./support/fixtures.ts";

test("HTTP 500 on the page list shows «Повторить», which opens the canvas once the list loads", async ({
  page,
  createProject,
}) => {
  const project = await createProject();
  const pagesList = new URL(`${API_URL}/projects/${project.id}/pages`);
  const isPagesList = (url: URL) =>
    url.origin === pagesList.origin && url.pathname === pagesList.pathname;
  await page.route(isPagesList, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: { code: "internal", message: "Internal error" } }),
        })
      : route.fallback(),
  );

  await page.goto(`/projects/${project.id}/pages/${project.pageId}`);
  // The client retries a 5xx twice before it gives up.
  const sidebarError = page.getByRole("alert").filter({ hasText: "Страницы не загрузились" });
  await expect(sidebarError).toBeVisible({ timeout: 20_000 });
  await expect(sidebarError.getByRole("button", { name: "Повторить" })).toBeEnabled();
  // The canvas area: a state screen (its title is the alert) with its own button.
  const canvasError = page.getByRole("alert").filter({ hasText: "Не удалось загрузить страницы" });
  await expect(canvasError).toBeVisible();
  const canvas = new CanvasPage(page);
  await expect(canvas.host).toHaveCount(0);

  await page.unroute(isPagesList);
  await canvasError.locator("..").getByRole("button", { name: "Повторить" }).click();

  await canvas.waitReady();
  await canvas.expectEditable();
  await expect(canvasError).toBeHidden();
  await expect(sidebarError).toBeHidden();
  await expect(page.getByRole("link", { name: "Страница 1" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});
