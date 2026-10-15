import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

// `*.db.test.ts` need a running Postgres (docker compose); they only run via
// `pnpm test:db`, which sets DB_TESTS=1.
const dbTests = process.env.DB_TESTS === "1";
// e2e/ holds Playwright's browser tests (`pnpm test:browser`), not Vitest's.
// Not this project's own: agents' git worktrees (.claude/worktrees, copies of
// the repo) and audit material in output/.
const elsewhere = [".claude/**", "output/**"];
const exclude = [...configDefaults.exclude, "e2e/**", ...elsewhere];

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // A change there (another checkout, a test report) must not reload the app.
  // Only this checkout's own folders: a dev server started inside a worktree
  // (.claude/worktrees/…) still watches its own files.
  server: {
    watch: {
      ignored: [...elsewhere, "test-results/**", "playwright-report/**"].map((glob) =>
        path.join(import.meta.dirname, glob),
      ),
    },
  },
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
