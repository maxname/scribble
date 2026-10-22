import { Database } from "@hocuspocus/extension-database";
import { Redis } from "@hocuspocus/extension-redis";
import { Server } from "@hocuspocus/server";
import { serve } from "@hono/node-server";
import pg from "pg";
import { componentMaster } from "../shared/component-master.ts";
import { redisLimiter } from "./agent/limits.ts";
import { createChatStream } from "./agent/llm.ts";
import { createApp } from "./api/app.ts";
import { createPgStore } from "./api/store.ts";
import { createTokenVerifier } from "./auth.ts";
import {
  COLLAB_WEBSOCKET_OPTIONS,
  type CollabContext,
  createCollabHooks,
  startSessionSweep,
} from "./collab.ts";
import { redisBudgetStore } from "./collab-budget.ts";
import { createCollabNotifier, redisAccessChannel } from "./collab-notifier.ts";
import { loadConfig } from "./config.ts";
import { getDocumentAccess } from "./db/access.ts";
import { backfillMasters } from "./db/components.ts";
import { backfillPageBlocks } from "./db/page-blocks.ts";
import { backfillPageDiagrams } from "./db/page-diagrams.ts";
import { backfillPreviews } from "./db/previews.ts";
import type { DocumentRef } from "./documents.ts";
import { runMigrations } from "./migrate.ts";
import { documentNodes, migratedNodes } from "./page-doc.ts";
import { documentBlocks, documentDiagrams, documentPreview } from "./preview.ts";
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
void backfillPreviews(pool).then(
  (count) => count > 0 && console.log(`page previews computed: ${count}`),
  (error: unknown) => console.error("page previews backfill failed", error),
);
void backfillPageBlocks(pool).then(
  (count) => count > 0 && console.log(`page block indexes computed: ${count}`),
  (error: unknown) => console.error("page blocks backfill failed", error),
);
void backfillPageDiagrams(pool).then(
  (count) => count > 0 && console.log(`page diagram indexes computed: ${count}`),
  (error: unknown) => console.error("page diagrams backfill failed", error),
);
void backfillMasters(pool).then(
  (count) => count > 0 && console.log(`component masters computed: ${count}`),
  (error: unknown) => console.error("component masters backfill failed", error),
);

const verifyToken = createTokenVerifier(config.oidc);
const documents = createDocumentStore(pool);
const documentAccess = (ref: DocumentRef, userId: string) => getDocumentAccess(pool, ref, userId);

const redis = new Redis({
  host: config.redis.host,
  port: config.redis.port,
  ...(config.redis.password ? { options: { password: config.redis.password } } : {}),
});
// A document's size limit holds across the replicas: growing changes are
// reserved in a total they share in Redis before they are accepted.
const collab = createCollabHooks({
  verifyToken,
  getDocumentAccess: documentAccess,
  budget: redisBudgetStore(redis.pub),
  accessStaleMs: config.collab.accessStaleMs,
});
const collabServer = new Server<CollabContext>({
  address: config.host,
  port: config.port,
  stopOnSignals: false, // shutdown below closes both listeners and the pool
  // Messages over the limit are cut off by the WebSocket server itself;
  // beforeHandleMessage refuses those and changes that would make a
  // document too large (shared/collab-limits.ts), here or merged with the
  // other replicas' (the shared budget); afterHandleMessage and,
  // for changes from other instances, afterLoadDocument bound what waits
  // for missing changes.
  websocketOptions: COLLAB_WEBSOCKET_OPTIONS,
  extensions: [
    redis,
    new Database({
      fetch: ({ documentName }) => documents.fetch(documentName),
      store: ({ documentName, state, document }) => {
        // The exact size for the document limit; big ones are logged.
        collab.documentStored(document, documentName, state.byteLength);
        // A page's thumbnail and referable blocks are derived here, as it is
        // stored (never from a client's render or sync path).
        const page = documentName.startsWith("page:");
        return documents.store(
          documentName,
          state,
          page ? documentPreview(document) : undefined,
          // What is derived beside it: a page's referable blocks and its
          // diagrams (the project's templates), a component's master block
          // (as a page's thumbnail is).
          page
            ? { blocks: documentBlocks(document), diagrams: documentDiagrams(document) }
            : documentName.startsWith("component:")
              ? { master: componentMaster(documentNodes(document)) }
              : undefined,
        );
      },
    }),
  ],
  onAuthenticate: collab.onAuthenticate,
  onTokenSync: collab.onTokenSync,
  afterLoadDocument: collab.afterLoadDocument,
  beforeHandleMessage: collab.beforeHandleMessage,
  afterHandleMessage: collab.afterHandleMessage,
});
await collabServer.listen();
// A connection ends with its token: beforeHandleMessage closes those that
// send, the sweep those that only listen. Every few minutes
// (COLLAB_ACCESS_RECHECK_MINUTES, 5) the sweep also looks up each
// connection's access again, in case a revocation from another instance was
// lost on the way (Redis pub/sub keeps nothing); while the database fails,
// connections whose access was not confirmed for
// COLLAB_ACCESS_STALE_MINUTES (15) are closed and have to authenticate again.
const stopSessionSweep = startSessionSweep(collabServer.hocuspocus, {
  getDocumentAccess: documentAccess,
  accessRecheckMs: config.collab.accessRecheckMs,
  accessStaleMs: config.collab.accessStaleMs,
});
console.log(
  `collab access: looked up again every ${config.collab.accessRecheckMs / 60_000} min, ` +
    `unconfirmed for at most ${config.collab.accessStaleMs / 60_000} min while the database fails`,
);

// After deletes and permission changes: this instance closes its connections
// right away, the other instances when the message reaches them over Redis.
const notifier = createCollabNotifier({
  hocuspocus: collabServer.hocuspocus,
  channel: redisAccessChannel(redis.pub),
});

// The agent reads a page from the open document when someone has it open
// (fresher than what was last stored; converted when it was loaded), else
// from the database (a copy converted in memory: migratedNodes). Its limits
// are kept in Redis, shared by every instance.
const agent = config.agent && {
  provider: config.agent.provider,
  model: config.agent.model,
  chat: createChatStream(config.agent),
  limiter: redisLimiter(redis.pub, config.agent.limits),
  readPage: async (pageId: string) => {
    const name = `page:${pageId}`;
    const open = collabServer.hocuspocus.documents.get(name);
    if (open) return documentNodes(open);
    const state = await documents.fetch(name);
    return state ? migratedNodes(state) : [];
  },
};
if (config.agent) {
  const { perMinute, maxConcurrent, dailyTokensPerProject, dailyTokensPerUser, dailyTokensTotal } =
    config.agent.limits;
  const or = (limit: number) => (limit > 0 ? limit : "no limit");
  console.log(
    `agent: ${config.agent.provider} · ${config.agent.model} · ${or(perMinute)} per minute and ${or(maxConcurrent)} at once per user; tokens a day: ${or(dailyTokensPerProject)} per project, ${or(dailyTokensPerUser)} per user, ${or(dailyTokensTotal)} in total`,
  );
}

console.log(
  `project files: ${config.workers.maxConcurrent} import(s) or export(s) at once, ${config.workers.heapMb} MB of heap each`,
);

const app = createApp({
  verifyToken: async (token) => (await verifyToken(token)).user,
  store: createPgStore(pool, { maxOwned: config.maxProjectsPerUser }),
  notifier,
  corsOrigins: config.api.corsOrigins,
  ...(agent && { agent }),
  workers: config.workers,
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
  stopSessionSweep();
  await notifier.close();
  await collabServer.destroy(); // flushes pending document stores
  await pool.end();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
