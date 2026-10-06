# scribble

Collaborative diagramming app (draw.io-like) with a Figma-like structure: **project → pages**.
A page is an infinite canvas (canvas content not built yet). Each project has a component
registry; permissions are per project: **owner / editor / viewer**.

## Stack
- Frontend: React 19, TypeScript 7 (native/Go compiler), react-router, TanStack Query, Pixi.js (canvas, upcoming)
- Realtime: Yjs + Hocuspocus
- Backend: Node 24, Hono (REST), Hocuspocus (WebSocket) — one process
- Data: PostgreSQL (plain SQL migrations), Redis
- Auth: Keycloak (OIDC)
- Tooling: Biome (lint + format), Vitest

## Commands
- Package manager: pnpm (do not use npm or yarn)
- Local services (Postgres, Redis, Keycloak): `cp .env.example .env` once, then `docker compose up -d`
- Server (REST `http://127.0.0.1:3000/api` + collab `ws://127.0.0.1:1234`): `pnpm dev:server` (watch) / `pnpm start:server`; runs pending migrations on start
- Frontend: `pnpm dev` (`http://localhost:5173`)
- Migrations: `pnpm migrate` (files in `server/migrations/NNNN_name.sql`; never edit an applied file — add a new one)
- Tests: `pnpm test` (unit, no services needed) · `pnpm test:db` (`*.db.test.ts`, throwaway Postgres DB, needs docker compose) · `pnpm e2e` (live stack: compose + `pnpm start:server`; logs in as the test users)
- Build / lint / format / typecheck: `pnpm build` · `pnpm lint` · `pnpm format` · `pnpm typecheck`

## Local services
- Postgres `localhost:5432`, Redis `localhost:6379`, Keycloak `http://localhost:8080` (admin/admin, dev only)
- OIDC: realm `scribble`, issuer `http://localhost:8080/realms/scribble`, public client `scribble-web` (code flow + PKCE S256, redirect `http://localhost:5173/*`), test users `dev`/`dev`, `editor`/`editor`, `viewer`/`viewer` (emails `<name>@scribble.local`; user ids are fixed in the realm JSON so `sub` stays stable across re-imports)
- Realm is imported from `docker/keycloak/import/scribble-realm.json` only when the realm does not exist yet; to re-import, delete the realm in Keycloak (admin API) and restart the container, or `docker compose down -v` (also wipes Postgres)

## Architecture
- `server/index.ts` composes everything: migrations, stores, Hocuspocus (`server/collab.ts` hooks), Hono app (`server/api/app.ts`).
- Data access: `server/db/*.ts` (functions taking a pool or transaction client; structural changes lock the project row). Expected failures are `StoreError` codes, mapped to HTTP in `server/api/errors.ts`.
- Permissions: one matrix in `server/permissions.ts` (`can(role, action)`), used by REST routes and collab hooks. Non-members get 404, members lacking an action 403. A project always keeps ≥1 owner and ≥1 page.
- Users are upserted from the token on every API request; members are invited by email of an already-registered user.
- Yjs documents are named `page:<uuid>` and `component:<uuid>` (`server/documents.ts`); anything else is rejected. Viewers (and everyone on a soft-deleted component) get read-only collab connections.
- After deletes and permission changes the API closes the affected WebSockets (`closeDocumentSockets`), so clients reconnect and are re-authorized. Hocuspocus' own `closeConnections()` is not enough (it leaves the client idle). Only the instance that served the request closes immediately; others rely on token sync/reconnect.
- Server code runs TypeScript natively on Node 24 (type stripping): relative imports in `server/` and `scripts/` need the `.ts` extension; no enums/namespaces.
- Frontend: `src/api/client.ts` (fetch + bearer token, `ApiError`), `src/api/queries.ts` (TanStack Query hooks; invalidations are exact on purpose), `src/auth/AuthGate.tsx` (deep links survive sign-in via `safeReturnTo`), `src/collab/useCollabDoc.ts` (opens a page/component document, exposes `readOnly`).

## Conventions
- Use Biome for lint and formatting; do not add ESLint or Prettier.
- Yjs documents are the source of truth for shared canvas state; do not mirror it in React state.
- Auth goes through Keycloak OIDC; never hand-roll sessions or token checks.
- Every permission decision goes through `server/permissions.ts`; do not inline role checks.
- REST errors use `{ error: { code, message, details? } }`.
