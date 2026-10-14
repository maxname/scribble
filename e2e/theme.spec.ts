// The owner badge reads in both themes (audit U2): its text against its
// background, from the computed styles, is at least 4.5:1 (it is 12px text).

import { contrastOf } from "./support/contrast.ts";
import { expect, test } from "./support/fixtures.ts";

for (const theme of ["dark", "light"] as const) {
  test.describe(`${theme} theme`, () => {
    test.use({ colorScheme: theme });

    test("the owner badge has a contrast of at least 4.5:1", async ({ page, createProject }) => {
      const project = await createProject();
      await page.goto(`/projects/${project.id}/pages/${project.pageId}`);
      await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${theme}\\b`));

      // In the project bar…
      const badge = page.getByRole("main").getByText("Владелец", { exact: true });
      await expect(badge).toBeVisible();
      expect(await contrastOf(badge)).toBeGreaterThanOrEqual(4.5);

      // …and on the project cards at Home.
      await page.goto("/");
      await expect(page.getByText(project.name).first()).toBeVisible();
      const cardBadge = page.getByRole("main").getByText("Владелец", { exact: true }).first();
      await expect(cardBadge).toBeVisible();
      expect(await contrastOf(cardBadge)).toBeGreaterThanOrEqual(4.5);
    });
  });
}
