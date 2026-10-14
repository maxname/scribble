import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

// `*.db.test.ts` need a running Postgres (docker compose); they only run via
// `pnpm test:db`, which sets DB_TESTS=1.
const dbTests = process.env.DB_TESTS === "1";
// e2e/ holds Playwright's browser tests (`pnpm test:browser`), not Vitest's.
const exclude = [...configDefaults.exclude, "e2e/**"];

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      "@shared": path.resolve(import.meta.dirname, "./shared"),
    },
  },
  test: {
    environment: "node",
    include: dbTests ? ["**/*.db.test.ts"] : configDefaults.include,
    exclude: dbTests ? exclude : [...exclude, "**/*.db.test.ts"],
  },
});
