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
Fill in once `package.json` exists:
- Package manager: pnpm (do not use npm or yarn)
- Dev: `pnpm dev`
- Build: `pnpm build`
- Test: `pnpm test`
- Lint/format: `pnpm exec biome check .` / `pnpm exec biome check --write .`
- Typecheck: `pnpm exec tsc --noEmit`

## Conventions
- Use Biome for lint and formatting; do not add ESLint or Prettier.
- Yjs documents are the source of truth for shared canvas state; do not mirror it in React state.
- Auth goes through Keycloak OIDC; never hand-roll sessions or token checks.
