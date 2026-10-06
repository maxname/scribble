import { Database } from "@hocuspocus/extension-database";
import { Redis } from "@hocuspocus/extension-redis";
import { Server } from "@hocuspocus/server";
import pg from "pg";
import { type AuthUser, createTokenVerifier } from "./auth.ts";
import { loadConfig } from "./config.ts";
import { runMigrations } from "./migrate.ts";
import { createDocumentStore } from "./storage.ts";

const config = loadConfig(process.env);

const pool = new pg.Pool({ connectionString: config.databaseUrl });
const applied = await runMigrations(pool);
if (applied.length > 0) {
  console.log(`applied migrations: ${applied.join(", ")}`);
}
const documents = createDocumentStore(pool);

const verifyToken = createTokenVerifier(config.oidc);

const server = new Server<{ user: AuthUser }>({
  address: config.host,
  port: config.port,
  extensions: [
    new Redis({ host: config.redis.host, port: config.redis.port }),
    new Database({
      fetch: ({ documentName }) => documents.fetch(documentName),
      store: ({ documentName, state }) => documents.store(documentName, state),
    }),
  ],

  // Any authenticated realm user may open any document for now; per-document
  // authorization belongs here once documents have owners.
  async onAuthenticate({ token, documentName }) {
    try {
      return { user: await verifyToken(token) };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      console.warn(`rejected connection to "${documentName}": ${reason}`);
      throw new Error("unauthorized");
    }
  },
});

await server.listen();
