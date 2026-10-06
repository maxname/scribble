import { Database } from "@hocuspocus/extension-database";
import { Redis } from "@hocuspocus/extension-redis";
import { Server } from "@hocuspocus/server";
import { serve } from "@hono/node-server";
import pg from "pg";
import { createApp } from "./api/app.ts";
import type { CollabNotifier } from "./api/context.ts";
import { createPgStore } from "./api/store.ts";
import { createTokenVerifier } from "./auth.ts";
import { type CollabContext, createCollabHooks } from "./collab.ts";
import { loadConfig } from "./config.ts";
import { getDocumentAccess } from "./db/access.ts";
import { runMigrations } from "./migrate.ts";
import { createDocumentStore } from "./storage.ts";

// One process, two listeners: the Hocuspocus collab server (WebSocket) and the
// REST API. Sharing the process lets the API close collab connections right
// after a delete or permission change.

const config = loadConfig(process.env);

const pool = new pg.Pool({ connectionString: config.databaseUrl });
const applied = await runMigrations(pool);
if (applied.length > 0) {
  console.log(`applied migrations: ${applied.join(", ")}`);
}

const verifyToken = createTokenVerifier(config.oidc);
const documents = createDocumentStore(pool);
const collab = createCollabHooks({
  verifyToken,
  getDocumentAccess: (ref, userId) => getDocumentAccess(pool, ref, userId),
});

const collabServer = new Server<CollabContext>({
  address: config.host,
  port: config.port,
  stopOnSignals: false, // shutdown below closes both listeners and the pool
  extensions: [
    new Redis({ host: config.redis.host, port: config.redis.port }),
    new Database({
      fetch: ({ documentName }) => documents.fetch(documentName),
      store: ({ documentName, state }) => documents.store(documentName, state),
    }),
  ],
  onAuthenticate: collab.onAuthenticate,
  onTokenSync: collab.onTokenSync,
});
await collabServer.listen();

// With several server instances only this one closes its connections right
// away; the others re-check on the next token sync or reconnect.
const notifier: CollabNotifier = {
  closeDocuments(names) {
    for (const name of names) {
      collabServer.hocuspocus.closeConnections(name);
    }
  },
};

const app = createApp({
  verifyToken,
  store: createPgStore(pool),
  notifier,
  corsOrigins: config.api.corsOrigins,
});
const api = serve({ fetch: app.fetch, hostname: config.api.host, port: config.api.port }, (info) =>
  console.log(`REST API: http://${config.api.host}:${info.port}/api`),
);

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`${signal} received, shutting down`);
  await new Promise<void>((resolve) => api.close(() => resolve()));
  await collabServer.destroy(); // flushes pending document stores
  await pool.end();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
