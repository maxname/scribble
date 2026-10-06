# scribble

Collaborative whiteboard/canvas app.

## Stack
- Frontend: React 19, TypeScript 7 (native/Go compiler), Pixi.js
- Realtime: Yjs + Hocuspocus
- Backend: Node LTS
- Data: PostgreSQL, Redis
- Auth: Keycloak (OIDC)
- Tooling: Biome (lint + format)

## Commands
- Package manager: pnpm (do not use npm or yarn)
- Dev: `pnpm dev`
- Collab server (Hocuspocus, `ws://127.0.0.1:1234`): `pnpm dev:server` (watch) / `pnpm start:server`; needs `docker compose up -d`
  - Runs TypeScript natively on Node 24 (type stripping): relative imports in `server/` need the `.ts` extension, no enums/namespaces
  - Auth: JWT from Keycloak verified via JWKS (issuer + `azp` must match); documents persist in Postgres table `documents`; Redis syncs multiple server instances
- Build: `pnpm build`
- Test: `pnpm test`
- Lint: `pnpm lint`
- Format: `pnpm format`
- Typecheck: `pnpm typecheck`
- Local services (Postgres, Redis, Keycloak): `cp .env.example .env` once, then `docker compose up -d`
  - Postgres `localhost:5432`, Redis `localhost:6379`, Keycloak `http://localhost:8080` (admin/admin, dev only)
  - OIDC: realm `scribble`, issuer `http://localhost:8080/realms/scribble`, public client `scribble-web` (code flow + PKCE S256, redirect `http://localhost:5173/*`), test users `dev`/`dev`, `editor`/`editor`, `viewer`/`viewer` (emails `<name>@scribble.local`; user ids are fixed in the realm JSON so `sub` stays stable across re-imports)
  - Realm is imported from `docker/keycloak/import/scribble-realm.json` only when the realm does not exist yet; to re-import, delete the realm in Keycloak or run `docker compose down -v`

## Conventions
- Use Biome for lint and formatting; do not add ESLint or Prettier.
- Yjs documents are the source of truth for shared canvas state; do not mirror it in React state.
- Auth goes through Keycloak OIDC; never hand-roll sessions or token checks.
