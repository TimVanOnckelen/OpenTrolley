# syntax=docker/dockerfile:1.7
# Production image: API + built web PWA (web/dist) + admin UI (backend/admin/dist).

ARG NODE_VERSION=22

# ---- build: install everything, build all workspaces ----
FROM node:${NODE_VERSION}-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
RUN npm ci
RUN npm run build

# ---- prod-deps: backend production dependencies only (+ generated Prisma client) ----
FROM node:${NODE_VERSION}-bookworm-slim AS prod-deps
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY backend/admin/package.json backend/admin/package.json
COPY web/package.json web/package.json
COPY mobile/package.json mobile/package.json
COPY e2e/package.json e2e/package.json
COPY docs/package.json docs/package.json
COPY packages/api-client/package.json packages/api-client/package.json
COPY packages/design-tokens/package.json packages/design-tokens/package.json
COPY packages/ui/package.json packages/ui/package.json
COPY packages/catalog/package.json packages/catalog/package.json
COPY packages/sync/package.json packages/sync/package.json
RUN npm ci --omit=dev --workspace @opentrolley/backend --include-workspace-root=false
COPY backend/prisma backend/prisma
RUN npx --no-install prisma generate --schema backend/prisma/schema.prisma

# ---- runtime ----
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates tini \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/data \
    CHECKPOINT_DISABLE=1 \
    PRISMA_HIDE_UPDATE_MESSAGE=1
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/package.json ./package.json
COPY --from=build /app/backend/package.json ./backend/package.json
COPY --from=build /app/backend/dist ./backend/dist
COPY --from=build /app/backend/prisma ./backend/prisma
# Workspace packages the backend imports at runtime (node_modules links to them).
COPY --from=build /app/packages/catalog/package.json ./packages/catalog/package.json
COPY --from=build /app/packages/catalog/dist ./packages/catalog/dist
COPY --from=build /app/packages/sync/package.json ./packages/sync/package.json
COPY --from=build /app/packages/sync/dist ./packages/sync/dist
# Built frontends; the server tolerates a missing/empty directory.
COPY --from=build /app/web/dist ./web/dist
COPY --from=build /app/backend/admin/dist ./backend/admin/dist
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/readyz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
# tini forwards SIGTERM so the server can shut down gracefully.
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "backend/dist/server.js"]
