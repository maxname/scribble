# scribble

Collaborative diagramming app (draw.io-like) with a Figma-like structure: **project → pages**.
A page is an infinite canvas (Pixi.js; basic shapes so far). Each project has a component
registry; permissions are per project: **owner / editor / viewer**.

## Stack
- Frontend: React 19, TypeScript 7 (native/Go compiler), react-router, TanStack Query (server state), Zustand (UI state), shadcn/ui on Base UI + Tailwind v4, Zod + react-hook-form, Pixi.js 8 (canvas)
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
- Validation: request schemas live in `shared/schemas.ts` (Zod) and are used by the API (`parseInput`) and the forms (`zodResolver`). The client imports `@shared/schemas`; server code imports it by relative path.
- Frontend data: `src/api/client.ts` (fetch + bearer token, `ApiError`), `src/api/queries.ts` (TanStack Query hooks; invalidations are exact on purpose), `src/auth/AuthGate.tsx` (deep links survive sign-in via `safeReturnTo`), `src/collab/useCollabDoc.ts` (opens a page/component document, exposes `readOnly`).
- UI shell: browser-like tabs. Home is pinned; each open project is a tab; tabs shrink to fit (down to an icon) instead of scrolling. The **active tab is derived from the URL** (`/` or `/projects/:id[/pages/:pageId]`, see `src/shell/tabs-routing.ts`); the Zustand store (`src/tabs/store.ts`, pure logic in `src/tabs/model.ts`) only keeps open tabs (with the page last shown) and recents, persisted per user in localStorage. Project tab = resizable sidebar (pages, components) + page canvas + Share dialog.
- Canvas (`src/canvas/`): `PageCanvas.tsx` (React: collab doc, floating bottom toolbar, lazy-loads the editor so Pixi gets its own chunk) → `editor.ts` (`CanvasEditor`, imperative Pixi app: pan/zoom camera (wheel, Space+drag, middle button; viewers also plain drag), draw, multi-select (empty-space drag = marquee selecting fully contained nodes, Shift+click toggles, ⌘/Ctrl+A; helpers in pure `selection.ts`), group move/delete/style/copy, resize (single node only), connectors (line ends attach to shapes: drop on a side anchor → fixed side, on the shape → floating; `startBinding`/`endBinding` `{nodeId, side|null}`; positions derived on read by `resolveConnectors` in pure `connectors.ts`, so moving shapes needs no writes; style `routing` straight|orthogonal, orthogonal routes are computed and never stored and go round shapes (`routing.ts`: fast elbow, else A* on an obstacle-edge grid, cached; zones holding an end are not obstacles); ports: ends on the same side are spread evenly (1/2, 1/3–2/3…), auto-ordered by their other end until reordered by dragging an end along the side (`Binding.order`); overlapping runs of different connectors are spread 8px apart (`nudge.ts`); deleting a shape freezes its connectors), line bends (pull a segment midpoint, drag/Shift-constrain a bend, double-click adds/removes, a bend dragged back into line disappears; pure `polyline.ts`; `radius` rounds bends), undo/redo (⌘Z, ⇧⌘Z/Ctrl+Y, toolbar; `history.ts` wraps Y.UndoManager over `nodes`+`order`, local edits only, explicit steps via `history.step(mergeKey?)` before each edit — one drag, one text-editing session, repeated same-property panel changes merge — and restores the selection from before the step), z-order (⌘]/⌘[ forward/backward past the nearest overlapping node, ⌥⌘]/⌥⌘[ front/back; pure `arrange.ts`, written with `setOrder`), hotkeys V R O T L, Esc, Delete, Space-drag, ⌘/Ctrl+C/X/V via document clipboard events and ⌘/Ctrl+D duplicate; payload format and paste placement in pure `clipboard.ts`, custom MIME `application/x-scribble+json` + labels as text/plain, so pastes work across pages/projects) on top of pure, unit-tested `geometry.ts` (16px grid `GRID`, snapping, hit tests, resize) and `viewport.ts` (camera math). Page doc layout (`doc.ts`): `nodes: Y.Map<id, Y.Map>` (rect/ellipse/triangle `x,y,width,height`; line `x1,y1,x2,y2` plus optional bend `points: {x,y}[]`, world px; plus flat style fields) + `order: Y.Array<id>` (z-order); `readNodes` validates remote data. Styles (`style.ts`, value sets and the API schema `nodeStyleSchema` in `shared/schemas.ts`): border color/width/solid-dashed-longdash-dotted-dashdot-none, fill color + none/solid/gradient (second color or `"auto"`, 4 directions)/hatch/crosshatch/dots, corner radius (rect, triangle), a subtle shadow, line arrowheads; missing/invalid fields fall back to `DEFAULT_STYLE`. Colors are `"ink"`/`"paper"` (follow the theme) or `#rrggbb` (fixed; palette = soft pastel diagram colors, the same hues as the presets). Style presets: 16 built-in (`BUILT_IN_PRESETS`, set border + fill together) plus project presets (table `style_presets`, `GET|POST /projects/:pid/presets`, `DELETE /projects/:pid/presets/:id`, actions `preset:*` — members read, editors manage, max 100 per project). Pixi drawing is in `render.ts` (`NodeView`), path math (rounded corners, dashes, arrowheads, patterns) in pure `outline.ts`. Shape labels: node field `text` (plain string, whole-label formatting via style fields `fontFamily` sans/mono/serif, `fontSize`, `bold`/`italic`/`underline`, `textColor`, `textAlign`, `verticalAlign`); layout math in `text.ts` (`textBox` per shape type), rendered as Pixi `Text` (resolution stepped with zoom, fonts loaded explicitly before drawing), edited in an HTML textarea overlay (double-click or Enter; Esc/⌘Enter/blur to finish). Lines have labels too: centred on the path's midpoint (`lineLabelBox`), wrapped at 200px, on a patch of canvas colour; double-click on a line edits its label (on a bend it removes the bend). Default `"ink"` text picks dark/light by contrast with an opaque fill (`resolveTextColor`). Right-hand `StylePanel` edits the selection; every change also becomes the user's default for new nodes (`style-defaults.ts`, localStorage per user). Viewers don't get the panel. Every created/edited coordinate is snapped to the grid (the grid is not drawn). Shift = square/circle or 0/45/90° lines. Dark theme inverts the canvas. Read-only (viewer, or not yet synced) = pan/zoom only.

## UI conventions (shadcn/ui)
- The UI is in Russian (hardcoded strings, no i18n library); API errors are shown in Russian by code (`localizeApiError` in `src/api/client.ts`), zod messages in `shared/schemas.ts` are Russian.
- Components are in `src/components/ui` (generated, `base-nova` style on **Base UI**): custom triggers use `render={<Button …/>}` (not `asChild`), `nativeButton={false}` when rendering a link, `Select` needs `items`, `ToggleGroup` values are arrays. Add components with `pnpm dlx shadcn@latest add <name>`; check docs with `pnpm dlx shadcn@latest docs <name>`.
- Icons are Tabler (`@tabler/icons-react`, the preset's set) via `src/components/icon.tsx` (`<Icon icon={IconHome} />`); inside buttons use `data-icon`, no size classes. Font: IBM Plex Sans; colors: zinc.
- Sizing: controls 32px (`h-8`, default button/input size), body text 14px (`text-sm`); use default sizes, not `sm`, for toolbar controls. Semantic color tokens only (no raw colors, no manual `dark:` overrides). Theme = next-themes (light/dark/system, `scribble-theme` key; `index.html` applies it before React loads).
- Forms: `Field`/`FieldLabel`/`FieldError` + react-hook-form + the shared Zod schema. Mutation results go to toasts (`sonner`, `src/lib/notify.ts`).
- Biome ignores the generated `src/components/ui` (keeps `shadcn add --diff` useful) and parses Tailwind v4 directives (`biome.json`).

## Conventions
- Use Biome for lint and formatting; do not add ESLint or Prettier.
- Yjs documents are the source of truth for shared canvas state; do not mirror it in React state.
- Auth goes through Keycloak OIDC; never hand-roll sessions or token checks.
- Every permission decision goes through `server/permissions.ts`; do not inline role checks.
- REST errors use `{ error: { code, message, details? } }`.
