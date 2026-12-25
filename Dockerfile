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
# What an installed app must offer for these screens, and which key it trusts.
COPY src-tauri/shell-offers.json src-tauri/hq-update-key.pub ./src-tauri/
COPY src ./src
# What the browser and the server must agree on: what a page and a database can hold,
# and what an agent can do in a file.
COPY server/shared ./server/shared
COPY server/files/agent/shared ./server/files/agent/shared
COPY server/files/database/shared ./server/files/database/shared
# The build checks the types of the tests as well, and one of them starts a server.
COPY server/tests/apart.d.mts ./server/tests/
COPY public ./public
COPY --from=brand /brand ./
RUN node ./scripts/check-brand-assets.mjs

RUN pnpm --filter @aaif/goose-sdk build:ts && pnpm build

# Described once more, now with when its commit was made, which the build above does not
# know. Only here, or no release could use that build again from the cache. Then signed for
# the installed apps, apart from the build so that nothing in it can read the key. Without
# a key, as in a build on one's own computer, nothing is signed.
#
# HQ_RELEASE_RUN is there so that this runs each time. A changed key alone does not count
# as a change for Docker, and a release run again after the key was put right stayed unsigned.
ARG HQ_COMMITTED_AT
ARG HQ_RELEASE_RUN
RUN --mount=type=secret,id=hq_update_key \
  HQ_COMMITTED_AT="$HQ_COMMITTED_AT" node ./scripts/release/client/describe.mjs dist \
  && HQ_UPDATE_KEY="$(cat /run/secrets/hq_update_key 2>/dev/null || true)" \
  node ./scripts/release/client/sign.mjs dist \
  && node ./scripts/compress-dist.mjs

# =============================================================================
# Stage 2: The editors for documents, spreadsheets and slides
# =============================================================================
# A program of its own under the AGPL, which HQ gives out on a second port. See
# office/README.md. Nothing here depends on the rest of HQ, so HQ can change without this
# being made again.
FROM node:24-alpine AS office
WORKDIR /office

# Fetches 625 MB and takes minutes. So this layer only has the files that decide how the
# result looks, and does not keep the archives.
COPY office/build ./build
RUN node -e 'import("/office/build/prepare.mjs").then((m) => m.prepare("/office/.cache"))' \
  && rm /office/.cache/*.zip

# What is ours. This takes seconds.
COPY office/build.mjs office/README.md office/LICENSE ./
COPY office/src ./src
RUN node build.mjs

# =============================================================================
# Stage 3: Minimal Non-Root Production Runtime (Web SPA + Control Plane API)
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
# With its licence, and with the source code that the licence asks for inside. HQ only
# reads it, and giving it to another user would put all 240 MB in the image twice.
COPY office/README.md office/LICENSE ./office/
COPY --from=office /office/dist ./office/dist

# Which repository and which commit this is, so that a change somebody made to HQ itself
# counts as live once the server that runs has it, see server/products/ownRelease.mjs. Only
# the release gives them. Down here, or every release would make the layers above again.
ARG HQ_REPO
ARG HQ_COMMIT
ENV HQ_REPO=$HQ_REPO
ENV HQ_COMMIT=$HQ_COMMIT

USER bolster
# HQ, and the office editors, which need an address of their own.
EXPOSE 4152 4153

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e 'fetch("http://127.0.0.1:4152/api/v1/health").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'

CMD ["node", "server/hq-server.mjs"]
