# syntax=docker/dockerfile:1.7
# Two images from one file:
#   docker build --target server -t scribble-server .   (REST API + collab, Node 26)
#   docker build --target web    -t scribble-web .      (the SPA on nginx)

FROM node:26-alpine AS base
WORKDIR /app
# Node 25+ ships without corepack: install the pnpm that package.json's
# packageManager pins ("pnpm@x.y.z"), so the image and CI use the same one.
COPY package.json ./
RUN npm install --global --no-fund --no-audit "$(node -p 'require("./package.json").packageManager')" \
 && npm cache clean --force \
 && pnpm --version

# All dependencies, to build the web app.
FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM deps AS build-web
COPY . .
# Type checks and tests run in CI; the image only needs the bundle.
RUN pnpm exec vite build

# Runtime dependencies of the server only.
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

FROM node:26-alpine AS server
ENV NODE_ENV=production \
    HOCUSPOCUS_HOST=0.0.0.0 \
    API_HOST=0.0.0.0
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json ./
COPY shared ./shared
COPY server ./server
USER node
EXPOSE 3000 1234
# TypeScript runs natively (type stripping); pending migrations run on start.
CMD ["node", "server/index.ts"]

FROM nginxinc/nginx-unprivileged:1.31-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/web-config.sh /docker-entrypoint.d/40-scribble-config.sh
COPY --from=build-web /app/dist /usr/share/nginx/html
EXPOSE 8080
