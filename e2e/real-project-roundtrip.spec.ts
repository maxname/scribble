// Opt-in regression against a real project. The source is only exported;
// every UI change happens on an imported copy owned by this test.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import { type ProjectArchive, readProjectArchive } from "../shared/project-file.ts";
import { accessToken } from "./support/auth.ts";
import { openPage } from "./support/canvas.ts";
import { API_URL, BASE_URL } from "./support/env.ts";
import { expect, test } from "./support/fixtures.ts";

const sourceId = process.env.E2E_SOURCE_PROJECT_ID;
const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");

async function exportProject(id: string): Promise<Uint8Array> {
  // Native fetch errors never include the request's Authorization header.
  for (let attempt = 0; attempt < 20; attempt++) {
    const response = await fetch(`${API_URL}/projects/${id}/export`, {
      headers: { Authorization: `Bearer ${await accessToken("dev")}` },
    });
    if (response.status === 429) {
      await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
      continue;
    }
    if (!response.ok) throw new Error(`Project export returned HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  }
  throw new Error("Project export remained busy");
}

// Import assigns fresh page, asset and component ids. Canonical identities
// compare content and references rather than those expected UUID changes.
// Database insertion timestamps may reorder icons/presets, so those lists
// are compared as multisets; page and canvas drawing order stay significant.
function fingerprint(archive: ProjectArchive): string {
  const identities = new Map<string, string>();
  archive.manifest.pages.forEach((page, index) => {
    if (page.id) identities.set(page.id, `page:${index}`);
  });
  const assets = archive.manifest.assets.map((asset) => {
    const bytes = archive.assets.get(asset.id);
    if (!bytes) throw new Error("A listed icon is absent from the project file");
    const key = `${asset.name}:${asset.mime}:${hash(bytes)}`;
    identities.set(asset.id, `asset:${key}`);
    return { name: asset.name, mime: asset.mime, bytes: bytes.length, hash: hash(bytes) };
  });
  archive.manifest.components?.forEach((component, index) => {
    const nodes = archive.components?.[index]?.nodes ?? [];
    identities.set(
      component.id,
      `component:${component.name}:${nodes
        .map((node) => node.id)
        .sort()
        .join(",")}`,
    );
  });
  const canonical = (value: unknown): unknown => {
    if (typeof value === "string") return identities.get(value) ?? value;
    if (Array.isArray(value)) return value.map(canonical);
    if (typeof value === "object" && value !== null)
      return Object.fromEntries(
        Object.entries(value)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, item]) => [identities.get(key) ?? key, canonical(item)])
          .sort(([a], [b]) => String(a).localeCompare(String(b))),
      );
    return value;
  };
  const sorted = (values: unknown[]) =>
    values.map((value) => JSON.stringify(canonical(value))).sort();
  return hash(
    JSON.stringify(
      canonical({
        pages: archive.pages.map((page, index) => ({
          name: archive.manifest.pages[index]?.name,
          ...page,
        })),
        components: sorted(
          (archive.components ?? []).map((component, index) => ({
            name: archive.manifest.components?.[index]?.name,
            deleted: archive.manifest.components?.[index]?.deleted === true,
            ...component,
          })),
        ),
        assets: sorted(assets),
        presets: sorted(archive.manifest.presets),
        colors: [...archive.manifest.colors].sort(),
      }),
    ),
  );
}

test("a real project copy survives editing, undo, reload and portable archive roundtrip", async ({
  page,
  api,
}, testInfo) => {
  test.skip(!sourceId, "Set E2E_SOURCE_PROJECT_ID to opt into a read-only source export");
  if (!sourceId) return;
  test.setTimeout(180_000);
  const created: string[] = [];
  let kept: string | undefined;
  const sourceBytes = await exportProject(sourceId);
  const source = readProjectArchive(sourceBytes);
  const expected = fingerprint(source);
  try {
    const copy = await api.importProject(`e2e-real-roundtrip-${Date.now()}`, sourceBytes);
    created.push(copy.id);
    expect(copy.id).not.toBe(sourceId);
    if (process.env.E2E_KEEP_PROJECT_COPY === "1") kept = copy.id;
    const imported = readProjectArchive(await exportProject(copy.id));
    expect(fingerprint(imported), "all imported nodes, styles, icons and references").toBe(
      expected,
    );

    const pageIndex = imported.pages.findIndex((item) =>
      item.nodes.some(
        (node) => node.type === "rect" && !node.ref && !node.componentRef && !node.groups,
      ),
    );
    const selectedPage = imported.pages[pageIndex];
    const pageId = imported.manifest.pages[pageIndex]?.id;
    const target = selectedPage?.nodes.find(
      (node) => node.type === "rect" && !node.ref && !node.componentRef && !node.groups,
    );
    if (!target || !pageId || !selectedPage)
      throw new Error("The project has no editable ordinary block");
    const canvas = await openPage(page, copy.id, pageId);
    await canvas.showSidebar();
    const byId = new Map(selectedPage.nodes.map((node) => [node.id, node]));
    const parents: string[] = [];
    let parent = target.parent;
    while (typeof parent === "string" && !parents.includes(parent)) {
      parents.unshift(parent);
      parent = byId.get(parent)?.parent;
    }
    for (const id of parents) {
      const fold = canvas.layers
        .locator(`[data-layer="${id}"]`)
        .getByRole("button", { name: "Развернуть", exact: true });
      if (await fold.isVisible()) await fold.click();
    }
    const row = canvas.layers
      .locator(`[data-layer="${target.id}"]`)
      .locator("button[aria-pressed]");
    await row.click();
    await row.press("Enter");
    await page.keyboard.press("ControlOrMeta+A");
    const changed = `Roundtrip check ${Date.now()}`;
    await page.keyboard.type(changed);
    await page.keyboard.press("Escape");
    await expect
      .poll(
        async () =>
          (await api.storedNodes(copy.id, pageId)).find((node) => node.id === target.id)?.text,
        { timeout: 20_000 },
      )
      .toBe(changed);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () => fingerprint(readProjectArchive(await exportProject(copy.id))), {
        timeout: 20_000,
      })
      .toBe(expected);
    await page.reload();
    await canvas.waitReady();
    await expect
      .poll(async () => fingerprint(readProjectArchive(await exportProject(copy.id))), {
        timeout: 20_000,
      })
      .toBe(expected);

    const roundtrip = await api.importProject(
      `e2e-real-second-import-${Date.now()}`,
      await exportProject(copy.id),
    );
    created.push(roundtrip.id);
    expect(roundtrip.id).not.toBe(sourceId);
    expect(fingerprint(readProjectArchive(await exportProject(roundtrip.id)))).toBe(expected);
    expect(
      fingerprint(readProjectArchive(await exportProject(sourceId))),
      "the source project remained untouched",
    ).toBe(expected);
    const report = {
      copyId: copy.id,
      copyUrl: `${BASE_URL}/projects/${copy.id}/pages/${pageId}`,
      sourceUnchanged: true,
      pages: source.pages.length,
      nodes: source.pages.reduce((sum, item) => sum + item.nodes.length, 0),
      icons: source.assets.size,
      components: source.components?.length ?? 0,
      references: source.pages.reduce(
        (sum, item) => sum + item.nodes.filter((node) => node.ref || node.componentRef).length,
        0,
      ),
      fingerprint: expected,
      secondImportVerified: true,
    };
    await writeFile(testInfo.outputPath("roundtrip-report.json"), JSON.stringify(report, null, 2));
    await page.screenshot({ path: testInfo.outputPath("real-project-copy.png") });
    console.info(JSON.stringify(report));
  } finally {
    await page.goto("/");
    for (const id of created.reverse())
      if (id !== kept && id !== sourceId) await api.deleteProject(id);
    if (kept) console.info(`Retained test copy: ${BASE_URL}/projects/${kept}`);
  }
});

test("a retained real project copy exports every frame as a PNG archive", async ({
  page,
  api,
}, testInfo) => {
  const projectId = process.env.E2E_VISUAL_COPY_PROJECT_ID;
  test.skip(!projectId, "Set E2E_VISUAL_COPY_PROJECT_ID to inspect a retained test copy");
  if (!projectId) return;
  test.setTimeout(180_000);
  // This test never edits documents, but still only accepts copies created above.
  expect((await api.getProject(projectId)).name).toMatch(/^e2e-real-roundtrip-/);
  const archive = readProjectArchive(await exportProject(projectId));
  const expected = fingerprint(archive);
  const frames = archive.pages.flatMap((item, index) =>
    item.nodes
      .filter((node) => node.type === "frame")
      .map((node) => ({ node, pageId: archive.manifest.pages[index]?.id })),
  );
  const first = frames[0];
  if (!first?.pageId) throw new Error("The test copy has no frame to inspect");
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  const canvas = await openPage(page, projectId, first.pageId);
  await canvas.showSidebar();
  await canvas.layers.locator(`[data-layer="${first.node.id}"] button[aria-pressed]`).click();
  // Layers reveals the whole frame; one more step also clears the floating toolbar.
  await canvas.toolbar.getByRole("button", { name: "Отдалить", exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath("real-project-whole-frame.png") });

  await page.getByRole("button", { name: "Действия с проектом" }).click();
  await page.getByRole("menuitem", { name: "Экспортировать проект…" }).click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Экспорт «" });
  await dialog.getByRole("button", { name: /Изображения PNG/ }).click();
  await dialog.getByRole("button", { name: "1×", exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 120_000 }),
    dialog.getByRole("button", { name: "Экспортировать", exact: true }).click(),
  ]);
  await download.saveAs(testInfo.outputPath("real-project-frames.zip"));
  const files = Object.entries(unzipSync(new Uint8Array(await readFile(await download.path()))));
  expect(files).toHaveLength(frames.length);
  const images = files.map(([name, bytes]) => {
    expect(name).toMatch(/\.png$/);
    expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = header.getUint32(16);
    const height = header.getUint32(20);
    expect(width).toBeGreaterThan(0);
    expect(height).toBeGreaterThan(0);
    return { width, height, bytes: bytes.length };
  });
  expect(fingerprint(readProjectArchive(await exportProject(projectId)))).toBe(expected);
  await writeFile(
    testInfo.outputPath("png-export-report.json"),
    JSON.stringify({ frames: frames.length, images, projectUnchanged: true }, null, 2),
  );
  console.info(JSON.stringify({ exportedFrames: images.length, projectUnchanged: true }));
});
