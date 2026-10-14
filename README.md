# scribble

Редактор архитектурных схем с совместной работой в реальном времени: проекты → страницы → бесконечный холст, фреймы, иконки сервисов, линии с автоматической прокладкой, экспорт в PNG и в файл проекта.

## Локальная разработка

```bash
cp .env.example .env
docker compose up -d        # Postgres, Redis, Keycloak
pnpm install
pnpm dev:server             # REST http://127.0.0.1:3000/api + collab ws://127.0.0.1:1234
pnpm dev                    # http://localhost:5173 (вход: dev / dev)
```

Проверки: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:db` (нужен docker compose), `pnpm test:browser` (Playwright по запущенному стенду — compose, сервер и `pnpm dev`; браузер один раз: `pnpm exec playwright install chromium`).

## Образы

Один `Dockerfile`, две цели:

```bash
docker build --target server -t scribble-server .   # REST API + collab (Node 24), миграции при старте
docker build --target web    -t scribble-web .      # SPA на nginx (порт 8080)
```

Адреса для веб-приложения задаются при запуске контейнера, один образ подходит для любого окружения:

| Переменная | Значение |
|---|---|
| `SCRIBBLE_API_URL` | база REST API; пусто — тот же origin (`/api`) |
| `SCRIBBLE_COLLAB_URL` | WebSocket совместной работы: `wss://…` или путь (`/collab`) |
| `SCRIBBLE_OIDC_AUTHORITY` | realm Keycloak, например `https://kc.example.com/realms/scribble` |
| `SCRIBBLE_OIDC_CLIENT_ID` | публичный клиент (`scribble-web`) |

Сервер настраивается переменными из `.env.example` (`DATABASE_URL` или `POSTGRES_*`, `REDIS_HOST`/`REDIS_PORT`/`REDIS_PASSWORD`, `OIDC_ISSUER`, `CORS_ORIGINS`). Проверка готовности: `GET /api/health`.

## Kubernetes (Helm)

Чарт `deploy/helm/scribble` ставит web и server, ingress на одном хосте (`/api` → REST, `/collab` → WebSocket, остальное → приложение) и по умолчанию PostgreSQL и Redis как подчарты Bitnami. Keycloak внешний.

```bash
helm install scribble oci://ghcr.io/maxname/charts/scribble --version <версия> \
  --set publicUrl=https://scribble.example.com \
  --set oidc.issuer=https://keycloak.example.com/realms/scribble \
  --set ingress.tls.enabled=true
```

- В клиенте Keycloak добавьте `https://scribble.example.com/*` в Valid redirect URIs и `https://scribble.example.com` в Web origins.
- Своя база и Redis: `postgresql.enabled=false` + `externalDatabase.url` (или `existingSecret`), `redis.enabled=false` + `externalRedis.*`.
- Подчарты Bitnami ссылаются на образы с тегом `latest`: после смены политики Bitnami бесплатны только они. Для продакшена задайте свои образы (`postgresql.image.*`, `redis.image.*`) или внешние сервисы.
- Все параметры — в `deploy/helm/scribble/values.yaml`.

## Версии и релизы

Версии ведёт [release-please](https://github.com/googleapis/release-please) по conventional commits:

- `fix:` — патч, `feat:` — минорная версия (до 1.0), `feat!:` / `BREAKING CHANGE:` — мажорная.
- После пуша в `main` бот держит открытым PR «release vX.Y.Z» с `CHANGELOG.md` и новой версией в `package.json` и `Chart.yaml`.
- Слияние PR создаёт тег и GitHub Release, затем публикуются образы `ghcr.io/maxname/scribble-server` и `scribble-web` (теги `X.Y.Z`, `X.Y`, `latest`, amd64 + arm64) и чарт `oci://ghcr.io/maxname/charts/scribble`.

CI (`.github/workflows/ci.yml`) на каждый PR и пуш в `main`: lint, типы, юнит-тесты, тесты базы, сборка, `helm lint` и сборка обоих образов.
