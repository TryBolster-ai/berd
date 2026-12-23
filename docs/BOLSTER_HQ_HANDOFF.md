# Bolster HQ — Engineering & Operations Handoff

> **Branch:** `feat/bolster-hq` (repo: `TryBolster-ai/berd`, forked from `block/berd`)  
> **Live Production URL:** `https://hq.bolsterbuilt.com`  
> **Last Updated:** 2026-12-22

This document gives any incoming engineer or AI agent everything required to understand, operate, extend, deploy, and package **Bolster HQ** across Cloud Web, macOS Desktop (Tauri 2), iOS, and Android (Capacitor 9).

---

## 1. Product & Architecture Overview

Bolster HQ is a multi-user, AI-native Company Operating Portal built on top of the Berd (Tauri 2 + React 19 + Goose/ACP) foundation with the **Bolster Design System** (Light & Dark tokens in `src/features/bolster-hq/bolster-hq.css`, Font Awesome iconography via `FaIcon.tsx`, rounded pill `.b-btn` controls, and animated 3D gloopie avatars in `public/assets/gloopies/`).

### Targets Built From One Codebase
1. **Cloud Web Portal + Multi-User Control Plane:** Single-origin Node 24 server (`server/hq-server.mjs`) serving the built Vite SPA (`dist/`) alongside `/api/v1/*`, SSE (`/api/v1/events`), and Streamable HTTP MCP (`/api/v1/mcp`).
2. **macOS Desktop App (`Bolster HQ.app` / `bolster-hq_0.6.6_aarch64.dmg`):** Tauri 2 bundle (`ai.bolster.hq`) with bundled Goose sidecar, local SQLite/Git Brain Rust commands (`src-tauri/src/commands/bolster_hq.rs`), and styled drag-to-Applications DMG (`scripts/package-macos-dmg.sh`).
3. **iOS & Android Mobile Apps:** Capacitor 9 projects (`ios/`, `android/`) synced from `dist/` (`pnpm build && pnpm exec cap sync`).

### Key Frontend Modules (`src/features/bolster-hq/`)
- `BolsterHqApp.tsx` — Root shell, Slack-style sidebar (HQ Canvas, My Day, Channels, Direct Messages excluding self, visible AI agents, Settings + theme toggle), top bar with live avatar stack + `⌘K` Command Palette, `#sso_token` / `#sso_error` OAuth callback handling.
- `store/useBolsterHqStore.ts` — Zustand store with synchronous warm boot (`localStorage`), IndexedDB snapshot cache + FIFO offline outbox (`storage/idbCache.ts`), SSE real-time sync (`message_created`, `message_updated`, `message_deleted`, `task_upserted`, `channel_upserted`, `user_upserted`, `notepad_updated`, `doll_moved`, `presence_updated`, `typing_indicator`, `brand_updated`), debounced infinite-canvas doll sync, and live mid-turn steering (`activeAgentTurns`).
- `platform/bridge.ts` — Unified HTTP/Tauri/Capacitor client bridge (`resolveControlPlaneBaseUrl` automatically uses `window.location.origin` in production web mode and `http://127.0.0.1:4152` in local web dev).
- `services/agentBridge.ts` — Routes chat `@agent` mentions and DMs through Tauri ACP (on desktop) or Buzz 1.0 `streamPluginTurnApi` (`POST /api/v1/agent-plugins/turn/stream`) with live token streaming, progressive MCP tool discovery, and structured tool-trace cards.
- `components/HqCanvasView.tsx` — True infinite pan/zoom 2D spatial canvas with animated 3D gloopies (`DollArtwork.tsx`) for teammates and 9 whimsical Berd-style 3D agent dolls, optional toggleable widgets, and bottom composer with voice transcription.
- `components/SlackChatView.tsx` — Slack-style channel & DM chat with hover actions, threads, Tasks (List/Board), Files & Artifacts, Memory, Channel RBAC Settings, live typing indicators, and inline mid-turn steering banner.
- `components/MyDayView.tsx` — Freeform inline notepad + two-way synced task list (person selector dropdown, `+ Task` insertion at cursor, channel/person/agent assignment).
- `components/DualSidePanel.tsx` — Resizable/collapsible right side panel with tabbed **Dual-Mode Design Canvas** (Product UI & Marketing Ad Studio, SQL-persisted frames, real `@coder`/`@ads-optimizer` handoff), **Git-Backed Brand System Editor** (`brand/BRAND.md`), and **Live Browser QA Runner**.
- `components/CompanySetupScreen.tsx` — Clean-first onboarding & sign-in screen (**Continue with Google `@bolsterbuilt.com`**, Email/Password sign-in when users exist, or clean company creation with 3D avatar picker when DB is empty).
- `components/SettingsView.tsx`, `Milestone2Panels.tsx`, `Milestone3Panels.tsx`, `OiKitAndSsoPanels.tsx` — Complete Settings area covering General/DB, Members & Roles + **Google Workspace SSO**, Agents & Harnesses + **Buzz 1.0 Agent Plugin Registry** + **`oi-kit` Workflow & Approval Console**, Company Brain, Repos & Artifacts, Storage & S3, AI Subscriptions, AES-256-GCM Credential Vault, Cron Routines, and Integrations (Meetings, Email Ingress, Git, Ads).

---

## 2. Backend Services & Database (`server/`)

### Dual-Engine Relational Database (`server/db/adapter.mjs`)
- **Production:** PostgreSQL 16 (`DATABASE_URL`, automatic RDS TLS handling).
- **Local Dev:** Zero-config SQLite 3 WAL (`node:sqlite`, `.bolster-hq-data/bolster-hq.db`).
- **Schema Files (applied idempotently on boot):**
  - `schema.sql` — Core tables (`workspace_meta`, `users`, `agents`, `canvas_widgets`, `channels`, `messages`, `tasks`, `notepad_blocks`, `brain_docs`, `vcs_connections`, `repositories`, `integrations`, `ai_subscriptions`, `vault_handles`, `routines`, `dashboards`, `ad_tests`, `optimizer_plays`, `sync_audit`).
  - `auth-schema.sql` — `user_credentials` (scrypt) and `auth_sessions` (Bearer tokens).
  - `milestone2-schema.sql` — `blob_objects`, `vault_secrets` (AES-256-GCM), `vault_audit_log`, `routine_runs`, `ai_usage_log`, `ingestion_events`.
  - `milestone3-schema.sql` — `artifact_repos`, `artifact_comments`, `browser_qa_runs`, `design_frames`.
  - `milestone5-schema.sql` — `sso_identities`, `oi_kit_sessions`, `oi_kit_approvals`.
  - `milestone6-schema.sql` — `agent_plugin_sessions`, `agent_session_tags` (indexed for O(1) tag-based session lookup).

### Core Backend Services (`server/services/`)
- `auth/auth.mjs` — Scrypt hashing, Bearer session extraction, and **hard server-side RBAC** (`filterWorkspaceForUser`, `canUserAccessChannel`, `canUserAccessAgent`, `canUserAccessThread`, `getAuthorizedBrainRepoIdsForUser`).
- `googleSsoService.mjs` — OAuth 2.0 + OIDC PKCE (`S256`) + CSRF state flow restricted to `allowedDomains` (default `bolsterbuilt.com`). Auto-provisions first-time `@bolsterbuilt.com` users, ensures the 9 default company agents + `repo-brain-pub` exist, encrypts client secret in Vault, and returns Bearer token via URL fragment (`#sso_token=...`).
- `vaultService.mjs` — Zero-Context AES-256-GCM Credential Vault & domain-allowlisted outbound HTTP proxy (`/api/v1/vault/proxy`). Raw secrets are never returned by read APIs or injected into agent context.
- `blobStore.mjs` — Pure-Node AWS SigV4 S3/MinIO/R2 + local `brain-blob://` object storage with retention sweeps (`30d` / `90d` / `365d` / `never`).
- `modelGateway.mjs` — Multi-subscription AI & media gateway with both batch (`complete`) and real SSE token streaming (`completeStream`) across Anthropic, OpenAI, and Google Gemini, plus ElevenLabs TTS → S3 blob, with usage & USD cost logging in `ai_usage_log`.
- `oiKitRuntime.mjs` — Re-entrant persisted state machine modeled on `oi-kit-agent 0.1.0-alpha.16`: `ApprovalGateOperation` → `SubagentOperation` (RBAC-enforced child sessions) → `ToolOperation` → `MaxTurnsOperation` → `UnhandledToolCallsOperation` → `InferenceRunner`.
- `bolsterMcpCatalog.mjs` — RBAC-scoped Streamable HTTP MCP JSON-RPC 2.0 server (`POST /api/v1/mcp`) with Buzz 1.0 **Progressive Tool Discovery** (`discover_tools`).
- `agentPluginRegistry.mjs` — Buzz 1.0 **Agent Plugin Architecture** (`goose-oi-kit` bundled default, `claude-code`, `codex`, `direct-gateway`) with system prompt overrides, progressive MCP tool discovery, tag-based session lookup (`agent_session_tags`), and live mid-turn steering (`POST /api/v1/agent-plugins/sessions/:id/steer`).
- `brandService.mjs` — Canonical Brand & Design System tokens persisted in SQL and Git-committed to `repo-brain-pub/brand/BRAND.md`.
- `artifactService.mjs`, `browserQaService.mjs`, `designCanvasService.mjs`, `ingestionService.mjs`, `routineEngine.mjs` — Git-backed ad-hoc artifact repos & worktrees, live server-side Browser QA runner, persistent Dual-Mode Design Canvas handoffs, meeting/email/Git/ads ingestion, and 5-field cron routine scheduler.

---

## 3. Live AWS Production Infrastructure (`us-east-1`, Account `629758629040`)

All Bolster HQ AWS resources are cleanly isolated from existing CostCertified/Bolster production databases and apps:

| Resource | Identifier / Value | Notes |
| --- | --- | --- |
| **Domain & DNS** | `https://hq.bolsterbuilt.com` | Route53 Alias `A` in Hosted Zone `Z10414522T1DS7AXLIPR5` (`bolsterbuilt.com`) |
| **TLS Cert** | ACM `arn:aws:acm:us-east-1:629758629040:certificate/7f0a703c-03c1-4797-9212-ed19e0504f8e` | DNS-validated, TLS 1.3 on ALB `:443` (`:80` → `:443` 301) |
| **Load Balancer** | `bolster-hq-alb` / Target Group `bolster-hq-tg` | `idle_timeout=600s` for SSE & AI token streaming, healthcheck `GET /api/v1/health` |
| **Compute** | ECS Fargate Cluster & Service `bolster-hq` (`1 vCPU / 2 GB`) | Security Group `sg-0a0ecd0304d55adf6`, ALB SG `sg-0...` (`bolster-hq-alb-sg`) |
| **Container Registry** | `629758629040.dkr.ecr.us-east-1.amazonaws.com/bolster-hq:latest` | `linux/amd64` built from root `Dockerfile` |
| **Database** | RDS PostgreSQL 16 `bolster-hq-pg` (`db.t4g.micro`, encrypted `gp3`) | **Private-only** (`no-publicly-accessible`), SG `sg-0485b847648f0d6b2` allows `:5432` ONLY from ECS Task SG |
| **Object Storage** | S3 Bucket `bolster-hq-media-629758629040` | Private, AES-256 encrypted, Block Public Access ON, IAM user `bolster-hq-s3` |
| **Secrets** | AWS Secrets Manager `bolster-hq/prod` | Stores `BOLSTER_VAULT_MASTER_KEY`, `PG_PASSWORD`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` |
| **Google OAuth** | Client ID `234054632224-jnlb7b8ddlaahe6acmuone60ljtjqkgp.apps.googleusercontent.com` | Redirect URI: `https://hq.bolsterbuilt.com/api/v1/auth/google/callback` (restricted to `@bolsterbuilt.com`) |
| **Logs** | CloudWatch `/ecs/bolster-hq` | 14-day retention |
| **Auto-Deploy CI** | `.github/workflows/deploy-bolster-hq.yml` | Triggers when `CI` has passed for a push to `main`, via GitHub OIDC role `arn:aws:iam::629758629040:role/BolsterHQGitHubDeployRole` |

---

## 4. Common Dev, Build & Deploy Commands

### Local Development
```bash
source ./bin/activate-hermit
pnpm hq:server    # Control plane on http://127.0.0.1:4152 (SQLite WAL in .bolster-hq-data/)
pnpm dev          # Vite frontend on http://localhost:1520/
```

### Quality Gates
```bash
source ./bin/activate-hermit
pnpm exec biome check src/features/bolster-hq server
pnpm typecheck
pnpm vitest run src/main.test.tsx src/app/App.test.tsx src/features/bolster-hq/
pnpm build
pnpm exec cap sync
```

### macOS Desktop Bundle (`Bolster HQ.app` & `bolster-hq_0.6.6_aarch64.dmg`)
```bash
source ./bin/activate-hermit
# Reuse cached Goose 1.57.0 binary if already built:
GOOSE_BIN=/Users/mikebignold/Library/Caches/berd-dev/cargo-target/release/goose just bundle
# Output DMG: /Users/mikebignold/Library/Caches/berd-tauri/cargo-target/release/bundle/dmg/bolster-hq_0.6.6_aarch64.dmg
```
- **Latest Verified Desktop Artifact:** `/Users/mikebignold/Library/Caches/berd-tauri/cargo-target/release/bundle/dmg/bolster-hq_0.6.6_aarch64.dmg` (`126 MB`, ad-hoc signed `Bolster HQ.app`, verified Finder `.DS_Store` drag-to-Applications layout, built at `0.6.6-dev.21+gc867b6c6`).
- **Desktop → Cloud Connection:** Inside `Bolster HQ.app`, open **Settings → General** and set **Remote sync server URL** to `https://hq.bolsterbuilt.com` to sync with your RDS PostgreSQL 16 + S3 production workspace.
> **macOS OpenSSL 3.6 Note:** If rebuilding Goose `1.57.0` (`361003ea`) from scratch on macOS with OpenSSL 3.6, pass a CMake toolchain file setting `set(LLAMA_OPENSSL OFF CACHE BOOL "" FORCE)` to avoid a `const X509_NAME*` error in `llama.cpp/vendor/cpp-httplib/httplib.cpp`.

### Manual AWS Deploy (from local Mac)
```bash
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin 629758629040.dkr.ecr.us-east-1.amazonaws.com
docker buildx build --platform linux/amd64 -t 629758629040.dkr.ecr.us-east-1.amazonaws.com/bolster-hq:latest --push .
aws ecs update-service --cluster bolster-hq --service bolster-hq --force-new-deployment --region us-east-1
aws ecs wait services-stable --cluster bolster-hq --services bolster-hq --region us-east-1
```

---

## 5. Known Gotchas & Important Conventions

1. **Untracked Pre-Existing Spec Docs:** Keep `docs/agent-workspace-master-spec.md`, `docs/bolster-contractor-agents-implementation.md`, `docs/bolster-contractor-agents-spec.md`, and `docs/teams-multiuser-spec.md` untracked unless explicitly asked to commit them.
2. **Case-Insensitive macOS Git (`justfile`):** Tracked filename is lowercase `justfile` — always stage with `git add justfile`.
3. **Ephemeral `/data` in ECS Fargate:** All relational data lives permanently in RDS PostgreSQL 16 and media lives in S3 `bolster-hq-media-629758629040`, while on-disk Git repos inside `/data/brain/` are currently ephemeral across Fargate task restarts. Mounting an **AWS EFS volume** at `/data` or syncing Git Brain repos to GitHub remote (`syncGitRepoApi`) is the recommended next durability upgrade.
4. **App Runner Account Restriction:** AWS account `629758629040` blocks creating new App Runner services (`InvalidRequestException`). Use ECS Fargate + ALB (already provisioned and better suited for long-lived SSE streams).
5. **No Raw Tailwind Colors / Strict Button Hygiene:** Use Bolster CSS tokens (`var(--b-*)`), `FaIcon.tsx` for icons, and `type="button"` on all non-submit `<button>` elements.

---

## 6. Recommended Next Priorities for the Next Agent

1. **Push `feat/bolster-hq` & Merge to `main`/`master`:** Activates `.github/workflows/deploy-bolster-hq.yml` for automatic zero-downtime AWS deploys on every push whose tests pass.
2. **Add Cloud Coding Workspace MCP Tools:** Add sandboxed `git_clone_worktree`, `read_file`, `edit_file`, `run_tests`, and `create_github_pr` (using Vault GitHub PAT/App token) to `BolsterMcpCatalog` so `@coder` can execute real coding tasks directly from `https://hq.bolsterbuilt.com`.
3. **Persistent EFS Volume or GitHub Remote Auto-Push for `/data`:** Ensure on-disk Git Brain & Ad-Hoc Artifact repositories survive ECS Fargate task replacements.
4. **Real OAuth Connectors (Gmail/Outlook, Zoom/Meet, GitHub Webhooks, Meta/Google Ads):** Plug live polling/webhook receivers into `ingestionService.mjs`.
5. **Native iOS / Android Builds & Push Notifications:** Archive TestFlight / Play Internal builds from `ios/` and `android/` pointing at `https://hq.bolsterbuilt.com`, with APNs/FCM push for `@mentions` and DMs.
