import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

// `*.db.test.ts` need a running Postgres (docker compose); they only run via
// `pnpm test:db`, which sets DB_TESTS=1.
const dbTests = process.env.DB_TESTS === "1";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "node",
    include: dbTests ? ["**/*.db.test.ts"] : configDefaults.include,
    exclude: dbTests ? configDefaults.exclude : [...configDefaults.exclude, "**/*.db.test.ts"],
  },
});
