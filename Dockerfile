# syntax=docker/dockerfile:1.7

# Bolster's licensed fonts and icons, which this public repository leaves out. Empty
# here. The release puts the private image in its place, with a build context named
# "brand". Without it HQ shows its free ones, or those `pnpm brand:assets` put here.
# A real folder, because Docker's cache takes copying from an image with nothing in it
# for the same as copying from the private one.
FROM node:24-alpine AS brand
RUN mkdir /brand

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
COPY public ./public
COPY --from=brand /brand ./
RUN node ./scripts/check-brand-assets.mjs

RUN pnpm --filter @aaif/goose-sdk build:ts && pnpm build && node ./scripts/compress-dist.mjs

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

COPY --from=builder /app/dist ./dist
COPY server ./server

# Install only what the server itself imports: the PostgreSQL driver (`pg`, MIT) and
# the engine that mods' server code runs in (QuickJS, MIT)
RUN npm init -y >/dev/null 2>&1 \
  && npm install --omit=dev --no-audit --no-fund pg@^8.23.1 \
       quickjs-emscripten-core@0.32.0 @jitl/quickjs-wasmfile-release-sync@0.32.0 \
  && mkdir -p /data \
  && chown -R bolster:bolster /app /data

USER bolster
EXPOSE 4152

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e 'fetch("http://127.0.0.1:4152/api/v1/health").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'

CMD ["node", "server/hq-server.mjs"]
