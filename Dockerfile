# syntax=docker/dockerfile:1.7

# =============================================================================
# Stage 1: Build @aaif/goose-sdk + Bolster HQ React 19 Production Bundle
# =============================================================================
FROM node:24-alpine AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.33.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY sdk/package.json ./sdk/package.json
RUN pnpm install --frozen-lockfile

COPY index.html tsconfig.json tsconfig.node.json postcss.config.js vite.config.ts ./
COPY sdk ./sdk
COPY resources ./resources
COPY distro ./distro
COPY scripts ./scripts
COPY tests ./tests
COPY src-tauri/crates/berdctl/api-surface.json src-tauri/crates/berdctl/cli-surface.json ./src-tauri/crates/berdctl/
COPY src ./src
# What the browser and the server must agree on: what a page and a database can hold,
# and what an agent can do in a file.
COPY server/shared ./server/shared
COPY server/files/agent/shared ./server/files/agent/shared
COPY server/files/database/shared ./server/files/database/shared
COPY public ./public

RUN pnpm --filter @aaif/goose-sdk build:ts && pnpm build

# =============================================================================
# Stage 2: Minimal Non-Root Production Runtime (Web SPA + Control Plane API)
# =============================================================================
FROM node:24-alpine AS runtime
WORKDIR /app

# git is required for Federated Git Brain + Ad-Hoc Git Artifact Repos + Git Sync
RUN apk add --no-cache git ca-certificates \
  && addgroup -S bolster \
  && adduser -S -G bolster bolster

ENV NODE_ENV=production
ENV BOLSTER_HQ_HOST=0.0.0.0
ENV BOLSTER_HQ_PORT=4152
ENV BOLSTER_HQ_DATA_DIR=/data
ENV BOLSTER_HQ_STATIC_DIR=/app/dist

# Only the packages the server imports, in the versions the app was built with
# (scripts/server-packages.mjs keeps the list). None of them needs an install script.
COPY server/package.json server/package-lock.json ./server/
RUN npm ci --prefix server --omit=dev --ignore-scripts --no-audit --no-fund

COPY --from=builder /app/dist ./dist
COPY server ./server
RUN mkdir -p /data && chown -R bolster:bolster /app /data

USER bolster
EXPOSE 4152

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e 'fetch("http://127.0.0.1:4152/api/v1/health").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'

CMD ["node", "server/hq-server.mjs"]
