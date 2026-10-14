// Browser tests (`pnpm test:browser`) against a running stack: docker compose
// up -d, pnpm start:server and pnpm dev (or a preview on :5173). E2E_BASE_URL,
// E2E_API_URL and E2E_COLLAB_URL (the SPA's collab WebSocket, for tests that
// cut it) point elsewhere; E2E_CHANNEL=chrome uses the installed Chrome.
// The "setup" project signs the test users in first (e2e/auth.setup.ts).
// Tests tagged @layout also run at 1024×768 and 768×1024.

import { defineConfig, devices } from "@playwright/test";
import { BASE_URL } from "./e2e/support/env.ts";

const CI = Boolean(process.env.CI);

const chromium = {
  ...devices["Desktop Chrome"],
  ...(process.env.E2E_CHANNEL && { channel: process.env.E2E_CHANNEL }),
};

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results",
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  workers: CI ? 2 : undefined,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: CI
    ? [["github"], ["list"], ["html", { open: "never" }]]
    : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: BASE_URL,
    locale: "ru-RU",
    timezoneId: "Europe/Moscow",
    colorScheme: "light",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /\.setup\.ts$/, use: chromium },
    {
      name: "chromium",
      use: { ...chromium, viewport: { width: 1440, height: 900 } },
      dependencies: ["setup"],
    },
    {
      name: "chromium-1024",
      use: { ...chromium, viewport: { width: 1024, height: 768 } },
      grep: /@layout/,
      dependencies: ["setup"],
    },
    {
      name: "chromium-768",
      use: { ...chromium, viewport: { width: 768, height: 1024 } },
      grep: /@layout/,
      dependencies: ["setup"],
    },
  ],
});
