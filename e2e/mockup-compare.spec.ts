// The app beside its design mockups, screen by screen (opt-in:
// MOCKUP_COMPARE=1). Each test imports the mockups' «Q4 roadmap»
// (support/mockup-project.ts), drives the app into the state of one mockup
// screen (output/plans/notes/mockups/png/<num>.png) and saves
// output/compare/<num>-app.png with a note on what was approximated
// (output/compare/notes/<num>.txt). Then MOCKUP_COMPOSE=1 puts each pair side
// by side in output/compare/<num>.png (the mockup on the left).
//
//   MOCKUP_COMPARE=1 pnpm exec playwright test e2e/mockup-compare.spec.ts --project=chromium
//   MOCKUP_COMPOSE=1 pnpm exec playwright test e2e/mockup-compare.spec.ts --project=chromium

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Page } from "@playwright/test";
import { AgentWindow, agentAnswer } from "./support/agent.ts";
import type { StoredNode } from "./support/api.ts";
import { type CanvasPage, openPage } from "./support/canvas.ts";
import { BASE_URL } from "./support/env.ts";
import { expect, type TestProject, test } from "./support/fixtures.ts";
import {
  type BundleMode,
  cameraFor,
  cameraOn,
  FRAMES,
  type FrameKey,
  KAFKA_LINKS,
  mockupNodes,
  mockupProjectFile,
  paymentSequence,
  roadmapMap,
} from "./support/mockup-project.ts";

// Where the mockups' pictures are and where the pairs go (MOCKUP_DIR,
// MOCKUP_OUT; default: this checkout's output/).
const MOCKUPS = resolve(process.env.MOCKUP_DIR ?? "output/plans/notes/mockups/png");
const OUT = resolve(process.env.MOCKUP_OUT ?? "output/compare");
const NOTES = resolve(OUT, "notes");
const COMPARE = process.env.MOCKUP_COMPARE === "1";
const COMPOSE = process.env.MOCKUP_COMPOSE === "1";
// MOCKUP_WEB: the SPA's files from another dev server (a worktree's, e.g.
// http://localhost:5174) under the stack's origin, so sign-in and CORS hold.
const WEB = process.env.MOCKUP_WEB?.replace(/\/+$/, "");
// A fulfilled page counts as public: let it reach the local API.
test.use(WEB ? { launchOptions: { args: ["--disable-features=LocalNetworkAccessChecks"] } } : {});

test.describe.configure({ mode: "parallel" });
test.setTimeout(120_000);

type Camera = { x: number; y: number; zoom: number };

interface Setup {
  camera?: Camera;
  // Frames (and other rows) unfolded in «Структура страницы».
  open?: string[];
  dark?: boolean;
  bundle?: BundleMode;
  focusSequence?: boolean;
  // Called once the project exists, before the page opens (the agent's mock).
  before?: () => Promise<void>;
}

interface Mockup {
  page: Page;
  canvas: CanvasPage;
  project: TestProject;
  camera: Camera;
  nodes: Map<string, StoredNode>;
}

type CreateProject = (options: { file: (name: string) => Uint8Array }) => Promise<TestProject>;

// The project imported (named «Q4 roadmap»), its first page opened with the
// outline and the view as the screen has them (the browser's remembered
// state, src/project/outline-store.ts) in the screen's theme.
async function openMockup(
  page: Page,
  createProject: CreateProject,
  api: { call(method: string, path: string, body?: unknown): Promise<unknown> },
  setup: Setup = {},
): Promise<Mockup> {
  const options = { bundle: setup.bundle ?? null, focusSequence: setup.focusSequence ?? false };
  const project = await createProject({ file: (name) => mockupProjectFile(name, options) });
  await api.call("PATCH", `/projects/${project.id}`, { name: "Q4 roadmap" });
  const camera = setup.camera ?? { x: 64, y: 64, zoom: 1 };
  const outline = {
    state: {
      open: setup.open ? { [project.pageId]: setup.open } : {},
      sections: {},
      views: { [project.pageId]: camera },
      sidebar: { width: 240, hidden: false },
      agent: { open: false, width: 340, right: 16, top: 12 },
      agentHintSeen: true,
    },
    version: 1,
  };
  await page.emulateMedia({ colorScheme: setup.dark ? "dark" : "light" });
  await page.addInitScript(
    ({ outline, dark }) => {
      localStorage.setItem("scribble-outline", JSON.stringify(outline));
      localStorage.setItem("scribble-theme", dark ? "dark" : "light");
    },
    { outline, dark: setup.dark ?? false },
  );
  await setup.before?.();
  const canvas = await openPage(page, project.id, project.pageId);
  // Icons come through the API; the canvas draws them once they are in.
  await page.waitForLoadState("networkidle");
  const nodes = new Map(mockupNodes(options).map((node) => [node.id, node]));
  return { page, canvas, project, camera, nodes };
}

// The app's picture of screen `num`, and what was approximated. The pointer
// is moved away first unless `keepPointer` (hover and drag states).
async function shoot(page: Page, num: string, note = "", keepPointer = false): Promise<void> {
  mkdirSync(NOTES, { recursive: true });
  if (!keepPointer) {
    await page.mouse.move(1, 1);
  }
  // Settled: hover cards, popovers and the canvas' next frame.
  await page.waitForTimeout(400);
  await page.screenshot({ path: resolve(OUT, `${num}-app.png`) });
  writeFileSync(resolve(NOTES, `${num}.txt`), note);
}

// A world point on screen (page coordinates) under the mockup's camera.
async function screen(m: Mockup, x: number, y: number) {
  const box = await m.canvas.host.boundingBox();
  if (!box) throw new Error("no canvas");
  return { x: box.x + m.camera.x + x * m.camera.zoom, y: box.y + m.camera.y + y * m.camera.zoom };
}

// A node's centre (or a point at fractions of its box) on screen.
async function onNode(m: Mockup, id: string, fx = 0.5, fy = 0.5) {
  const node = m.nodes.get(id);
  if (!node) throw new Error(`no node ${id}`);
  return screen(m, (node.x ?? 0) + (node.width ?? 0) * fx, (node.y ?? 0) + (node.height ?? 0) * fy);
}

async function click(
  m: Mockup,
  id: string,
  options: { shift?: boolean; fx?: number; fy?: number } = {},
) {
  const point = await onNode(m, id, options.fx, options.fy);
  if (options.shift) await m.page.keyboard.down("Shift");
  await m.page.mouse.click(point.x, point.y);
  if (options.shift) await m.page.keyboard.up("Shift");
}

const OVERVIEW: Camera = { x: 37, y: 70, zoom: 0.44 };
const OVERVIEW_OPEN = [FRAMES.payment.id, FRAMES.roadmap.id, FRAMES.sales.id];
const DEV_THREE = ["dev-airflow", "dev-postgres", "dev-clickhouse"];
// Off the lines crossing the DEV column's blocks (their right part).
const ASIDE = { fx: 0.88, fy: 0.75 };

// The frame and its first-level rows unfolded, the frame's view.
const frameSetup = (key: FrameKey, open: string[] = []): Setup => ({
  camera: cameraFor(key),
  open: [FRAMES[key].id, ...open],
});

// The sequence at full size (focus), its view as the 2.x screens have it.
function sequenceSetup(): Setup {
  const { box } = paymentSequence(true);
  return {
    focusSequence: true,
    camera: cameraOn({ x: box.x - 16, y: box.y - 40 }, Math.min(0.75, 872 / (box.width + 32))),
    open: [FRAMES.payment.id, "seq-payment"],
  };
}

// The view as the editor last reported it (300 ms after it settles, into
// the remembered outline), once it holds still: entering a diagram brings
// it into view.
async function syncCamera(m: Mockup): Promise<void> {
  const read = () =>
    m.page.evaluate((pageId) => {
      const stored = JSON.parse(localStorage.getItem("scribble-outline") ?? "{}");
      return JSON.stringify(stored?.state?.views?.[pageId] ?? null);
    }, m.project.pageId);
  let last = "";
  for (let i = 0; i < 20; i++) {
    await m.page.waitForTimeout(400);
    const now = await read();
    if (now === last && now !== "null") break;
    last = now;
  }
  m.camera = JSON.parse(last) as Camera;
}

// The diagram selected as an object, then opened (Enter); the view as the
// editor moved it.
async function enterDiagram(m: Mockup, id: string, fx = 0.5, fy = 0.5) {
  await click(m, id, { fx, fy });
  await m.page.keyboard.press("Enter");
  await expect(m.canvas.crumbs).toBeVisible();
  await syncCamera(m);
}

// The focused sequence's heads, lifelines and messages on screen.
function sequenceGeometry() {
  const { laid } = paymentSequence(true);
  const head = (id: string) => {
    const found = laid.participants.find((p) => p.participant.id === id);
    if (!found) throw new Error(id);
    return found;
  };
  const messageOf = (id: string) => {
    const found = laid.messages.find((msg) => msg.item.id === id);
    if (!found) throw new Error(id);
    return found;
  };
  return { laid, head, messageOf };
}

if (!COMPOSE) {
  test.skip(!COMPARE, "the mockup comparison runs on demand (MOCKUP_COMPARE=1)");
}

test.describe("screens", () => {
  test.skip(COMPOSE, "composing only");
  test.beforeEach(async ({ page }) => {
    if (!WEB) return;
    await page.route(`${BASE_URL}/**`, async (route) => {
      const response = await route.fetch({ url: route.request().url().replace(BASE_URL, WEB) });
      await route.fulfill({ response });
    });
  });

  test("1.1 page of frames", async ({ page, createProject, api }) => {
    await openMockup(page, createProject, api, { camera: OVERVIEW, open: OVERVIEW_OPEN });
    await shoot(page, "1.1");
  });

  test("1.2 insert palette", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, { camera: OVERVIEW, open: OVERVIEW_OPEN });
    await m.canvas.openPalette();
    await shoot(page, "1.2");
  });

  test("1.3 palette search postgres", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, { camera: OVERVIEW, open: OVERVIEW_OPEN });
    const palette = await m.canvas.openPalette();
    await palette.getByRole("textbox", { name: "Что вставить" }).fill("postgres");
    await shoot(
      page,
      "1.3",
      "Блока PostgreSQL нет: технологий в каталоге нет — только иконки и шаблоны",
    );
  });

  test("1.4 palette nothing found", async ({ page, createProject, api, mockAgent }) => {
    const m = await openMockup(page, createProject, api, {
      camera: OVERVIEW,
      open: OVERVIEW_OPEN,
      before: async () => {
        await mockAgent(page);
      },
    });
    const palette = await m.canvas.openPalette();
    await palette.getByRole("textbox", { name: "Что вставить" }).fill("квазар");
    await expect(palette.getByText(/Ничего не нашлось/)).toBeVisible();
    await shoot(
      page,
      "1.4",
      "Приближение: «vault» в каталоге приложения есть (блок Vault), поэтому запрос — «квазар».",
    );
  });

  test("1.5 palette diagrams", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, { camera: OVERVIEW, open: OVERVIEW_OPEN });
    const palette = await m.canvas.openPalette();
    await palette.getByRole("tab", { name: "Диаграммы" }).click();
    await shoot(page, "1.5");
  });

  test("1.6 convert the selection", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("schema", ["c-dev"]));
    for (const [i, id] of DEV_THREE.entries()) await click(m, id, { ...ASIDE, shift: i > 0 });
    await page
      .getByRole("toolbar", { name: "Действия с выделением" })
      .getByRole("button", { name: "Превратить" })
      .click();
    await shoot(page, "1.6");
  });

  test("1.7 diagram selected as an object", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("payment"));
    await click(m, "seq-payment", { fx: 0.5, fy: 0.3 });
    await expect(m.canvas.editDiagram).toBeVisible();
    await shoot(page, "1.7");
  });

  test("1.8 the agent made a frame with a diagram", async ({
    page,
    createProject,
    api,
    mockAgent,
  }) => {
    let agent: Awaited<ReturnType<typeof mockAgent>> | null = null;
    const m = await openMockup(page, createProject, api, {
      ...frameSetup("payment"),
      before: async () => {
        agent = await mockAgent(page);
      },
    });
    await m.canvas.layer(FRAMES.payment.name).click();
    const window = new AgentWindow(page);
    await window.open();
    // The answer draws the payment scenario on a new frame (participants
    // named like the schema's blocks become references to them).
    (agent as unknown as { reply(text: string): void }).reply(
      agentAnswer({
        title: "Последовательность оплаты",
        plan: ["Нарисую последовательность оплаты"],
        blocks: [
          [
            {
              op: "add",
              key: "q",
              type: "sequence",
              text: "Оплата заказа",
              x: 0,
              y: 2208,
              width: 16,
              height: 16,
              mermaid:
                "sequenceDiagram\n  autonumber\n  actor C as Клиент\n  participant OA as Order API\n" +
                "  participant AF as Antifraud\n  participant B as Billing\n  participant PG as Postgres Pro\n" +
                "  C->>OA: POST /orders/{id}/pay\n  OA->>AF: check(order)\n  AF-->>OA: score\n" +
                "  alt score < 0.7\n  OA->>B: charge(amount)\n  B->>PG: INSERT payment\n  PG-->>B: id\n" +
                "  B-->>OA: paid\n  else иначе\n  OA-->>C: 402 · отказ\n  end\n  OA-->>C: 200 · статус",
            },
          ],
        ],
        words:
          "Создал фрейм «Оплата заказа» справа от схемы и положил на него диаграмму-последовательность.\n\n" +
          "- 5 участников, 3 из них — ссылки на блоки схемы\n" +
          "- 9 сообщений и фрагмент alt по скорингу\n- Нумерация и подписи в моноширинном\n\n" +
          ">> Открыть текст",
      }),
    );
    await window.ask(
      "Нарисуй последовательность оплаты заказа по этой схеме: клиент, Order API, антифрод, биллинг и база",
    );
    await expect(window.text(/Готово · 1 правка/)).toBeVisible();
    await shoot(
      page,
      "1.8",
      "Приближение: ответ агента подставлен тестом (настоящая правка: последовательность на новом фрейме); локальный участник — Antifraud.",
    );
  });

  test("1.9 export by frames", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, { camera: OVERVIEW, open: OVERVIEW_OPEN });
    await m.canvas.toolbar.getByRole("button", { name: "Экспорт", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Изображения PNG", { exact: true }).click();
    await shoot(page, "1.9");
  });

  test("pop-export the toolbar's export", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, { camera: OVERVIEW, open: OVERVIEW_OPEN });
    await m.canvas.toolbar.getByRole("button", { name: "Экспорт", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await shoot(page, "pop-export");
  });

  test("2.1 empty sequence", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, {
      camera: cameraFor("oauth"),
      open: [FRAMES.oauth.id],
    });
    await enterDiagram(m, "seq-oauth", 0.5, 0.5);
    await shoot(page, "2.1");
  });

  test("2.2 a new participant between heads", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, sequenceSetup());
    await enterDiagram(m, "seq-payment", 0.5, 0.05);
    const { head } = sequenceGeometry();
    const [client, order] = [head("p-client"), head("p-order")];
    const gap = await screen(m, (client.x + order.x) / 2, client.head.y + client.head.height / 2);
    await page.mouse.move(gap.x, gap.y);
    await page.mouse.click(gap.x, gap.y);
    const picker = page.getByRole("dialog", { name: "Новый участник" });
    await expect(picker).toBeVisible();
    await picker.getByRole("textbox", { name: "Найти блок или назвать участника" }).fill("Led");
    await shoot(page, "2.2", "", true);
  });

  test("2.3 drag a head", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, sequenceSetup());
    await enterDiagram(m, "seq-payment", 0.5, 0.05);
    const { head } = sequenceGeometry();
    const fraud = head("p-fraud");
    const [client, order] = [head("p-client"), head("p-order")];
    const from = await screen(m, fraud.x, fraud.head.y + 20);
    const to = await screen(m, (client.x + order.x) / 2 + 20, fraud.head.y + 60);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await shoot(page, "2.3", "", true);
    await page.mouse.up();
  });

  test("2.4 pull a new message", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, sequenceSetup());
    await enterDiagram(m, "seq-payment", 0.5, 0.05);
    const { head, laid } = sequenceGeometry();
    const y = laid.lifelineBottom - 8;
    const from = await screen(m, head("p-order").x, y);
    const to = await screen(m, head("p-postgres").x, y);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.mouse.up();
    const draft = page.getByRole("dialog", { name: "Новое сообщение" });
    await draft.getByRole("textbox", { name: "Подпись сообщения" }).fill("SELECT order");
    await shoot(page, "2.4", "", true);
  });

  test("2.5 a message's words in place", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, sequenceSetup());
    await enterDiagram(m, "seq-payment", 0.5, 0.05);
    const { messageOf } = sequenceGeometry();
    const msg = messageOf("m5");
    const label = await screen(m, (msg.x1 + msg.x2) / 2, msg.y - 13);
    await page.mouse.click(label.x, label.y);
    await page.mouse.dblclick(label.x, label.y);
    await expect(page.getByRole("textbox", { name: "Подпись сообщения" })).toBeFocused();
    await page.keyboard.press("End");
    await shoot(page, "2.5");
  });

  test("2.6 a participant linked to a block", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, sequenceSetup());
    await enterDiagram(m, "seq-payment", 0.5, 0.05);
    const { head } = sequenceGeometry();
    const pg = head("p-postgres");
    const point = await screen(m, pg.x, pg.head.y + 20);
    await page.mouse.click(point.x, point.y);
    await shoot(page, "2.6");
  });

  async function mindNode(m: Mockup, id: string) {
    const map = roadmapMap();
    const found = map.laid.nodes.find((n) => n.node.id === id);
    if (!found) throw new Error(id);
    // The layout is laid out from the map's corner, in world points.
    return screen(m, found.box.x + found.box.width / 2, found.box.y + found.box.height / 2);
  }

  test("2.7 a mind map's node picked", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("roadmap"));
    const root = await mindNode(m, "n-root");
    await page.mouse.click(root.x, root.y);
    await page.keyboard.press("Enter");
    await expect(m.canvas.crumbs).toBeVisible();
    await syncCamera(m);
    const load = await mindNode(m, "n-load");
    await page.mouse.click(load.x, load.y);
    await shoot(page, "2.7");
  });

  test("2.8 a mind map's words in place", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("roadmap"));
    const root = await mindNode(m, "n-root");
    await page.mouse.click(root.x, root.y);
    await page.keyboard.press("Enter");
    await expect(m.canvas.crumbs).toBeVisible();
    await syncCamera(m);
    const load = await mindNode(m, "n-load");
    await page.mouse.click(load.x, load.y);
    await page.mouse.dblclick(load.x, load.y);
    // A clear field over the node (MindEditInput): only the caret shows it.
    await expect(page.getByRole("textbox", { name: "Текст узла" })).toBeFocused();
    await shoot(
      page,
      "2.8",
      "Приближение: показана правка подписи на месте (F2); перенос узла в другую ветку перетаскиванием не снят одновременно.",
    );
  });

  test("2.9 a data model's column in place", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("sales"));
    const model = m.nodes.get("model-sales") as StoredNode;
    const PAD = 16;
    const header = await screen(m, (model.x ?? 0) + PAD + 125, (model.y ?? 0) + PAD + 17);
    await page.mouse.dblclick(header.x, header.y);
    await expect(m.canvas.crumbs).toContainText("Модель данных");
    await syncCamera(m);
    const amount = await screen(
      m,
      (model.x ?? 0) + PAD + 60,
      (model.y ?? 0) + PAD + 34 + 4 * 24 + 12,
    );
    await page.mouse.click(amount.x, amount.y);
    await page.keyboard.press("Enter");
    await shoot(page, "2.9");
  });

  test("3.1 a block's mini bar", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("schema", ["c-dev"]));
    await click(m, "dev-airflow", ASIDE);
    await shoot(page, "3.1");
  });

  test("3.2 smart block", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("payment"));
    const frame = FRAMES.payment;
    const from = await screen(m, frame.x + 336, frame.y + 520);
    const to = await screen(m, frame.x + 576, frame.y + 576);
    await m.canvas.pickTool("r", "Прямоугольник");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.press("Enter");
    // The catalog has no technologies (the user's decision): a generic form
    // stands in for the mockup's PostgreSQL.
    await page.keyboard.type("База");
    await shoot(
      page,
      "3.2",
      "«База» → «База данных» вместо «Postgr» → PostgreSQL: технологий в каталоге нет",
    );
  });

  test("3.3 hover a block: «+» to continue", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("schema", ["c-dev"]));
    const centre = await onNode(m, "dev-postgres");
    await page.mouse.move(centre.x, centre.y, { steps: 4 });
    const node = m.nodes.get("dev-postgres") as StoredNode;
    const plus = await screen(
      m,
      (node.x ?? 0) + (node.width ?? 0) + 14,
      (node.y ?? 0) + (node.height ?? 0) / 2,
    );
    await page.mouse.move(plus.x, plus.y, { steps: 6 });
    await shoot(page, "3.3", "", true);
  });

  test("3.4 dragging: guides and gaps", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("schema", ["c-dev"]));
    const from = await onNode(m, "dev-clickhouse", 0.3, 0.5);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 30, from.y + 6, { steps: 6 });
    await page.mouse.move(from.x + 4, from.y + 2, { steps: 6 });
    await shoot(page, "3.4", "", true);
    await page.mouse.up();
  });

  test("3.5 deleting a block used elsewhere", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("schema", ["c-dev"]));
    await click(m, "dev-postgres", ASIDE);
    await page.keyboard.press("Delete");
    await expect(page.getByRole("alertdialog", { name: /^Удалить/ })).toBeVisible();
    await shoot(
      page,
      "3.5",
      "Приближение: удаляется «Postgres Pro» (DEV) — на него ссылается участник «Postgres» в «Оплата заказа»; в макете — «Apache Airflow + dbt» с участником и веткой карты мыслей.",
    );
  });

  test("3.6 flowchart in a rows container", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("check", ["c-lanes"]));
    await click(m, "fl-charge");
    await shoot(page, "3.6");
  });

  test("4.1 container from «Вставить»", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("flow"));
    const palette = await m.canvas.openPalette();
    await palette.getByRole("textbox", { name: "Что вставить" }).fill("Контейнер");
    await palette
      .getByRole("button", { name: /^Контейнер/ })
      .first()
      .click();
    await expect(palette).toBeHidden();
    const frame = FRAMES.flow;
    const from = await screen(m, frame.x + 560 * frame.scale, frame.y + 368 * frame.scale);
    const to = await screen(m, frame.x + 810 * frame.scale, frame.y + 528 * frame.scale);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 10 });
    await shoot(page, "4.1", "", true);
    await page.mouse.up();
  });

  test("4.2 selection → «В контейнер»", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("schema", ["c-dev"]));
    for (const [i, id] of DEV_THREE.entries()) await click(m, id, { ...ASIDE, shift: i > 0 });
    await page
      .getByRole("toolbar", { name: "Действия с выделением" })
      .getByRole("button", { name: "В контейнер" })
      .hover();
    // The pointer over «В контейнер»: the new container previewed.
    await shoot(page, "4.2", "", true);
  });

  test("4.3 container: DMZ and mTLS", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("flow"));
    await click(m, "z-dmz", { fx: 0.5, fy: 0.06 });
    await shoot(page, "4.3");
  });

  test("4.4 treemap container", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("platform", ["t-root"]));
    await click(m, "t-root", { fx: 0.3, fy: 0.025 });
    await shoot(page, "4.4");
  });

  async function pickFrame(m: Mockup, key: FrameKey) {
    const frame = FRAMES[key];
    const name = await screen(m, frame.x + 30 / m.camera.zoom, frame.y - 8 / m.camera.zoom);
    await m.page.mouse.click(name.x, name.y);
    await expect(m.canvas.panel.getByRole("heading", { name: "Фрейм", level: 2 })).toBeVisible();
  }

  test("5.1 sheet: stamp and legend", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("parts"));
    await pickFrame(m, "parts");
    await shoot(page, "5.1");
  });

  test("5.2 sheet format presets", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("parts"));
    await pickFrame(m, "parts");
    await m.canvas.panel.getByRole("combobox", { name: "Формат" }).click();
    await shoot(page, "5.2");
  });

  test("5.3 sheet bounds", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("payment"));
    await pickFrame(m, "payment");
    await m.canvas.panel.getByRole("switch", { name: /Показывать границы листа/ }).click();
    await shoot(
      page,
      "5.3",
      "Приближение: у фрейма «Оплата заказа» свой размер (не A3), блока «Notifications» за краем нет.",
    );
  });

  test("5.4 the legend gathers itself", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("parts"));
    const frame = FRAMES.parts;
    const legend = await screen(m, frame.x + 120, frame.y + frame.height - 120);
    await page.mouse.click(legend.x, legend.y);
    await expect(m.canvas.panel.getByRole("heading", { name: "Легенда", level: 2 })).toBeVisible();
    await shoot(page, "5.4");
  });

  test("5.5 a block's port", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("parts", ["p-dev"]));
    await click(m, "p-postgres");
    const port = await onNode(m, "p-postgres", 0, 0.5);
    await page.mouse.click(port.x, port.y);
    await shoot(page, "5.5");
  });

  test("5.6 dark: sheets stay light", async ({ page, createProject, api }) => {
    await openMockup(page, createProject, api, {
      camera: OVERVIEW,
      open: OVERVIEW_OPEN,
      dark: true,
    });
    await shoot(page, "5.6");
  });

  test("5.7 dark: insert palette", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, {
      camera: OVERVIEW,
      open: OVERVIEW_OPEN,
      dark: true,
    });
    await m.canvas.openPalette();
    await shoot(page, "5.7");
  });

  test("5.8 dark: a container and its settings", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, { ...frameSetup("flow"), dark: true });
    await click(m, "z-dmz", { fx: 0.5, fy: 0.06 });
    await shoot(page, "5.8");
  });

  // The ten links, by their folder in «Структура страницы» («Связи 10»: all
  // from Kafka; only the Kafka frame is unfolded): a click selects them all.
  async function selectKafkaLinks(m: Mockup) {
    const folder = m.canvas.layers
      .getByRole("listitem")
      .filter({ has: m.page.getByRole("button", { name: "Связи", exact: true }) });
    await expect(folder).toContainText(String(KAFKA_LINKS.length));
    await folder.getByRole("button", { name: "Связи", exact: true }).click();
  }

  test("5.9 dark: gather links into a bundle", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, { ...frameSetup("kafka"), dark: true });
    await selectKafkaLinks(m);
    await page
      .getByRole("toolbar", { name: "Действия со связями" })
      .getByRole("button", { name: /Собрать в пучок/ })
      .click();
    await shoot(page, "5.9");
  });

  test("5.10 dark: editing a sequence", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, { ...sequenceSetup(), dark: true });
    await enterDiagram(m, "seq-payment", 0.5, 0.05);
    const { messageOf } = sequenceGeometry();
    const msg = messageOf("m5");
    const label = await screen(m, (msg.x1 + msg.x2) / 2, msg.y - 13);
    await page.mouse.click(label.x, label.y);
    await page.mouse.dblclick(label.x, label.y);
    await page.keyboard.press("End");
    await shoot(page, "5.10");
  });

  // The mockup's 6.1 shows a hint pill «10 связей из Kafka — собрать в
  // пучок?»; the hint is gone (the user's decision: bundles are made only
  // from links the user selects), so this shoots the loose fan without it.
  test("6.1 the loose fan: ten links from one block, no hint", async ({
    page,
    createProject,
    api,
  }) => {
    await openMockup(page, createProject, api, frameSetup("kafka"));
    await expect(page.getByText("собрать в пучок?")).toHaveCount(0);
    await shoot(page, "6.1");
  });

  test("6.2 select links → «Собрать в пучок»", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, frameSetup("kafka"));
    await selectKafkaLinks(m);
    await page
      .getByRole("toolbar", { name: "Действия со связями" })
      .getByRole("button", { name: /Собрать в пучок/ })
      .click();
    await shoot(page, "6.2");
  });

  // A press on the link to «billing» just before its block.
  async function nearBilling(m: Mockup) {
    const node = m.nodes.get("k-billing") as StoredNode;
    return screen(m, (node.x ?? 0) - 10, (node.y ?? 0) + (node.height ?? 0) / 2);
  }

  test("6.3 bus bundle", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, { ...frameSetup("kafka"), bundle: "bus" });
    const point = await nearBilling(m);
    await page.mouse.click(point.x, point.y);
    await shoot(page, "6.3");
  });

  test("6.4 metro bundle", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, {
      ...frameSetup("kafka"),
      bundle: "metro",
    });
    const point = await nearBilling(m);
    await page.mouse.click(point.x, point.y);
    await shoot(page, "6.4");
  });

  test("6.5 one link of a bundle", async ({ page, createProject, api }) => {
    const m = await openMockup(page, createProject, api, {
      ...frameSetup("kafka"),
      bundle: "metro",
    });
    const point = await nearBilling(m);
    await page.mouse.click(point.x, point.y);
    await page.mouse.click(point.x, point.y);
    await shoot(page, "6.5");
  });
});

// Each pair side by side: the mockup on the left, the app on the right, the
// screen's title and the note on top.
test("compose the pairs", async ({ page }) => {
  test.skip(!COMPOSE, "MOCKUP_COMPOSE=1 composes the pairs");
  const index = resolve(dirname(MOCKUPS), "project/screens/index.json");
  const screens = JSON.parse(readFileSync(index, "utf8")) as {
    num: string;
    label: string;
  }[];
  await page.setViewportSize({ width: 2904, height: 1000 });
  const data = (path: string) => `data:image/png;base64,${readFileSync(path).toString("base64")}`;
  const html = (text: string) =>
    text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c] ?? c);
  for (const { num, label } of screens) {
    const app = resolve(OUT, `${num}-app.png`);
    if (!existsSync(app)) continue;
    const notePath = resolve(NOTES, `${num}.txt`);
    const note = existsSync(notePath) ? readFileSync(notePath, "utf8") : "";
    await page.setContent(`<!doctype html><html><body style="margin:0;background:#2b2522;
      font:15px/1.4 -apple-system,'IBM Plex Sans',sans-serif;color:#f3eeeb">
      <div style="display:flex;gap:8px;padding:8px">
        <figure style="margin:0"><figcaption style="height:40px">Макет · ${html(label)}</figcaption>
          <img src="${data(resolve(MOCKUPS, `${num}.png`))}" width="1440" height="900"></figure>
        <figure style="margin:0"><figcaption style="height:40px">Приложение${note ? ` · <span style="color:#f5c26b">${html(note)}</span>` : ""}</figcaption>
          <img src="${data(app)}" width="1440" height="900"></figure>
      </div></body></html>`);
    await page.screenshot({ path: resolve(OUT, `${num}.png`), fullPage: true });
  }
});
