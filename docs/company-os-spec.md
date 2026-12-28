# Berd Company OS — Gap Analysis, OSS Ecosystem Audit & Product Specification

- **Status:** Draft v1.0 (Pre-Build Product & Architecture Spec)
- **Baseline:** `block/berd` `v0.6.5` (`77422a95`, Apache-2.0)
- **Date:** 2026-12-15
- **Working Name:** **Berd HQ** (Company Operating Harness & Collaborative Portal)
- **License Policy:** All integrated or adapted open-source components **MUST** use a permissive license compatible with Apache-2.0 (**Apache-2.0**, **MIT**, **BSD-2/3-Clause**, **ISC**). Copyleft (GPL/AGPL/LGPL), weak-copyleft (MPL-2.0), and source-available/fair-source licenses (BSL, SSPL, ELv2, DOSP, tldraw commercial) are explicitly excluded from core dependencies.

---

## 1. Executive Vision & Core Thesis

**Berd HQ** expands Berd from a single-user desktop coding-agent client into a **collaborative, all-in-one Company Operating Portal** built specifically for software companies.

Every real employee—engineers, designers, marketers, finance, HR, ops, and leadership—logs into one unified portal where they collaborate with each other and with a pre-configured executive & functional roster of AI agents (**CEO, COO, Coder, Product Designer, Cybersecurity, Finance, HR, Marketing**).

### Five Architectural Pillars

1. **Coding-Harness-First Core:** Coding harnesses (Goose, Claude Code, Codex, OpenCode, Pi) are the strongest context-gathering and tool-using runtimes available because they navigate, search, edit, and verify file trees natively. Every company function—not just engineering—runs on top of this coding-harness substrate via ACP (Agent Client Protocol).
2. **The Hidden Git "Company Brain":** Company memory is a structured Git repository of plain Markdown files (`company/`, `meetings/`, `decisions/`, `projects/`, `brand/`, `playbooks/`, `people/`) automatically synced behind the scenes. Non-technical users never touch Git. Large binaries (Zoom/Meet recordings, videos, Figma/design assets, PDFs) live in S3 and are referenced in Markdown via opaque IDs (`brain-blob://<ulid>`). Every agent across every harness has a universal `brain_*` toolset to read, search, and commit memories.
3. **Zero-Context Credentials & Safe Execution:** Agents use third-party APIs, SaaS OAuth connections, and AWS accounts via opaque capability handles (`cred://...`) injected at an outbound network/MCP/STS broker boundary—**raw secrets never enter model context or transcripts**.
4. **Multiplayer Canvas + Slack-Like Comms + Collaborative Artifacts:** Berd's spatial Canvas evolves into a live company floor showing online employees, what each person is actively working on, pinned chats, automations, and live artifacts. Slack-like channels and DMs let humans and agents collaborate seamlessly with universal `@` mentions in any input field. Ad-hoc mini-repos power interactive dashboards and artifacts stored in a shared, searchable Artifact Store.
5. **Integrated Creative & Verification Surfaces:** A single **Brand & Design System Hub** feeds a dual-mode **Design Canvas** (interactive Product UI prototyping before coding + high-volume Marketing Ad Studio) and a **Built-in Agentic Browser** for live app testing, QA, and web automation.

---

## 2. Gap Analysis: Berd `v0.6.5` vs. Berd HQ Requirements

This audit is grounded directly in the current `block/berd` codebase (`77422a95`).

| Capability Area | What Already Exists in Berd `v0.6.5` | Exact Codebase Anchors | What Is Missing (Gap) |
|---|---|---|---|
| **1. Coding Harness Core & Multi-Harness ACP** | Native `goose serve` sidecar + ACP bridges (`claude-acp`, `codex-acp` bundled in `acp-tools.lock.json`; `copilot-acp`, `amp-acp`, `cursor-agent`, `pi-acp` in catalog); experimental Remote SSH ACP (`ssh:<host>#<wireId>`); auto model routing (`Why this model?`) & favorites. | `src/features/providers/curatedProviders.ts`, `acp-tools.lock.json`, `src/shared/api/acpBackendId.ts`, `docs/auto-model-routing.md` | Multi-subscription pooling (org + personal Claude/Gemini/OpenAI accounts with quota failover); non-LLM media model subscriptions (**ElevenLabs**, **Seedance**, image gen); cross-harness agent-to-agent callable tool surface; cloud-hosted multi-tenant harness runners (beyond SSH). |
| **2. Pre-Programmed Company Role Agents** | 7 starter agents (`berdy`, `tinker`, `wildcard`, `pushback`, `choosey`, `copycat`, `agt-builder`); Agent Builder; ZIP/PNG/MD sharing; custom gloopies; `berd-orchestrator` + `berdctl` (`session create/send/list`). | `distro/agents/*.md`, `src/features/agents/`, `distro/skills/berd-orchestrator/SKILL.md`, `src/features/berdctl/` | Pre-programmed company role pack (**CEO, COO, Coder, Product Designer, Cybersecurity, Finance, HR, Marketing**) with role-specific skills, org chart hierarchy, per-role credential/Brain permission scopes, budgets, and typed A2A (agent-to-agent) delegation across harnesses. |
| **3. Hidden Git "Company Brain" + Memory Tool** | Local git wrappers (`git.rs`, `git_changes.rs`), `Cmd+K` session/message search, local file mentions, multi-folder project context. | `src-tauri/src/commands/git.rs`, `src/features/search/`, `src/features/projects/lib/` | Hidden org-wide Markdown Git Brain with zero-UI auto-pull/commit/branch-merge; universal `brain_remember` / `brain_search` / `brain_read` / `brain_link` MCP server injected into every harness; hybrid BM25 + semantic vector search; automatic context injection per project/channel. |
| **4. S3 Large-File / Media Storage** | Local artifact cache & startup asset loader (`convertFileSrc`). | `src/shared/api/artifacts.ts`, `src-tauri/src/commands/artifacts.rs` | S3/R2-compatible blob storage service with `brain-blob://<ulid>` stable IDs, presigned upload/download URLs, automatic media thumbnailing/transcoding, lifecycle policies, and transparent resolution inside Markdown, chat, artifacts, and Design Canvas. |
| **5. Meeting & SaaS Ingestion (Zoom, Google Meet, etc.)** | Connections UI catalog (`Slack`, `Google Drive`, `Google Calendar`, `Gmail`, `Linear`, `Jira`, `Notion`, `Salesforce`, etc.) and local Parakeet/Apple/OpenAI speech transcription. | `src/features/connections/catalog.ts`, `src-tauri/src/commands/openai_audio.rs` | **Critical gap:** Berd's Connections UI is wired to Block's proprietary internal `kgoose` / `sq agent-tools`! No Zoom or Google Meet bot/webhook ingestion; no automated recording → S3 + transcript/summary/action-items → Brain Markdown pipeline; no open self-hosted OAuth connector runtime. |
| **6. Zero-Context Credential Vault & AWS Credentials** | OS keychain / Goose config for LLM keys, `openai_voice_credentials.rs`, tool-level permission prompts (`securityPermissionHandler.ts`), log redaction (`log_redaction.rs`). | `src/features/security/`, `src-tauri/src/services/log_redaction.rs`, `src-tauri/src/commands/openai_voice_credentials.rs` | Zero-context secret-injection proxy (agents hold opaque `cred://` handles, never raw keys/tokens); outbound HTTP header injection + stdout/response scrubbing; **AWS STS `AssumeRole` / OIDC / IAM Identity Center** short-lived credential broker; org/team/role RBAC & audit log on every credential use. |
| **7. Cron Jobs & Routines** | Automations UI (`src/features/automations/`), `AutomationOutputWidget` on Home canvas, local detached `berd-monitor` watchers. | `src/features/automations/`, `src-tauri/src/commands/automations.rs`, `distro/skills/berd-monitor/` | **Critical gap:** `automations.rs` is 100% backed by Block's internal `kgoose` (`v3/create-tile`, `v3/generate-cron-schedule`). Missing a standalone, open-source durable cron/routine & webhook runner with retries, run history, budget caps, HITL gates, and Brain/channel outputs. |
| **8. Multi-Repo Software Engineering & Ad-Hoc Artifact Repos** | Attach multiple local folders to a Project (`attachProjectFolder`), git diff Changes rail, experimental PR tracker (`pull-requests`). | `src/features/projects/`, `src/features/pull-requests/`, `src/features/berdctl/commands/impl/attachProjectFolder.ts` | Org-level Repo Registry (website, mobile/web app, backend, infra) synced with GitHub/GitLab; automatic cloud/local git worktrees per task; one-click **ad-hoc Artifact/Dashboard Repo** creation (scaffold → preview → git-version → publish) + Postgres-backed collaborative Artifact Store. |
| **9. Multi-User Auth, Live Canvas Presence & Slack-like Comms** | Single-user desktop app; spatial `Home` canvas with 12 widget types (`AgentPin`, `ChatCanvasCard`, `ChatPin`, `PromptPin`, `AutomationOutput`, `StickyNote`, `Checklist`, `Label`, `ProjectArtifact`, etc.); `@` mention autocomplete in chat composer (files, skills, personas). | `src/features/home/widgets/catalog.ts`, `src/features/chat/ui/mentionDetection.ts`, `src/features/auth/` | Company multi-user SSO/OIDC + RBAC; multiplayer CRDT Canvas showing **online employees, avatars, active activity/app/repo, and live cursors**; Slack-like human-to-human & human-to-agent channels, DMs, threads, unread badges; universal `@agent` / `@person` / `@brain` / `@artifact` mention engine usable in *every* text field (channels, canvas notes, design comments, artifacts). |
| **10. Built-in Agentic Browser** | None (only Tauri WebView for Berd UI itself). | N/A | Embedded Chromium/CDP browser pane inside the portal shared by humans and agents: live interactive navigation, auth-session preservation, agent DOM/a11y/visual control, E2E test execution against local/staging company apps, console/network capture, trace/screenshot archiving to S3. |
| **11. Brand / Design System Hub & Design/Marketing Canvas** | `src/features/design-system/` is an internal dev explorer for Berd's *own* Goose UI components—not a user-editable company brand hub. `Home` canvas is a widget board, not a design tool. | `src/features/design-system/AGENTS.md` | Dedicated **Brand & Design System Hub** (`brand/tokens.json` W3C DTCG tokens, logos/fonts in S3, component library, tone-of-voice, ad guardrails) + **Dual-Mode Design Canvas**: (a) **Product Design Mode** (live React/Tailwind component preview + visual edits before engineering implementation) and (b) **Marketing Ad Studio** (multi-format ad batch creation across Meta/LinkedIn/Google/App Store/video using brand tokens + ElevenLabs/Seedance/image models). |
| **12. Project Management & Freeform Daily Task Notepad** | Basic standalone `ChecklistWidget` on Home canvas (local widget JSON only, no project/task database, no assignee, no due dates). | `src/features/home/widgets/ChecklistWidget.tsx` | Full Asana-style **Projects & Tasks** database (create projects, assign tasks to people or agents, List/Board views, due dates, priorities) + per-person **My Day** view + a **Freeform Daily Notepad Canvas** where users write notes freely between inline first-class Task Blocks inserted right at the cursor (`+ Add task` / `[]` / `/task`) that **two-way sync live with the Postgres task database** so no task is ever trapped in a note. |

---

## 3. Permissive Open-Source Harness & Component Survey

Every recommended project below has been verified as **MIT** or **Apache-2.0** (as permissive as Berd's Apache-2.0).

### 3.1 Recommended Permissive Stack (Adopt / Adapt / Wrap)

| Domain | Project | Repo | License | How Berd HQ Uses It |
|---|---|---|---|---|
| **Primary Coding Harness** | **Goose** | `aaif-goose/goose` | Apache-2.0 | Already Berd's core ACP engine; keep as primary default harness. |
| **Secondary Coding Harnesses** | **OpenCode** | `anomalyco/opencode` | MIT | Optional ACP harness + donor for LSP/repo context indexing and clean multi-provider routing. |
| **Sandboxed Cloud Harness** | **OpenHands** | `OpenHands/OpenHands` | MIT | Donor for containerized agent execution sandboxes, event-stream architecture, and terminal+browser+code workspaces. |
| **Lightweight SDK Harness** | **Pi Mono** | `badlogic/pi-mono` | MIT | Already wired (`pi-acp`); ideal ultra-fast harness for lightweight routines, memory extraction, and sub-agent tasks. |
| **Local OS Sandbox / CLI** | **Codex CLI** | `openai/codex` | Apache-2.0 | Already bundled (`codex-acp`); borrow Seatbelt/Landlock sandboxing patterns for local runs. |
| **Checkpointing / Diff UX** | **Cline** | `cline/cline` | Apache-2.0 | Borrow shadow-git workspace checkpointing and step-by-step rollback UX for coding sessions. |
| **Company Org-Chart Agent Patterns** | **Paperclip** | `paperclipai/paperclip` | MIT | Reference architecture for company-level agent org charts, role budgets, heartbeat routines, and approval governance. |
| **Multi-Model & Media Gateway** | **Portkey AI Gateway** / **Bifrost** | `Portkey-AI/gateway` / `maximhq/bifrost` | MIT | Unified API gateway for multi-subscription routing (Claude, Gemini, OpenAI, Bedrock, Ollama) + custom provider plugins for **ElevenLabs** & **Seedance**, quota fallback, and spend tracking. |
| **Hidden Git Brain Engine** | **Gitoxide** | `GitoxideLabs/gitoxide` | MIT OR Apache-2.0 | Pure-Rust Git engine embedded into Tauri & Brain Sync daemon—zero shell-out git operations, fast worktrees, invisible commits/merges. |
| **Hybrid Brain Search** | **Tantivy** + **LanceDB** | `quickwit-oss/tantivy` / `lancedb/lancedb` | MIT / Apache-2.0 | Combined exact/BM25 lexical search + semantic vector search over Brain Markdown & transcripts; runs locally or backed directly by S3. |
| **Durable Cron & Routines** | **Hatchet** (or **Temporal**) | `hatchet-dev/hatchet` / `temporalio/temporal` | MIT / MIT | Replaces Block's `kgoose` automations. **Hatchet** is Postgres-native, lightweight, and ideal for v1 cron schedules, event triggers, retries, rate limits, and HITL waits; Temporal is the enterprise drop-in upgrade path. |
| **Meeting Capture & Transcription** | **Vexa** | `Vexa-ai/vexa` | Apache-2.0 | Self-hosted meeting bot & transcription API for Zoom, Google Meet, and Teams; streams transcripts & recordings directly into S3 + Brain repo. |
| **SaaS Connectors (OAuth/Webhooks)** | **Activepieces (MIT Core)** | `activepieces/activepieces` | MIT (core only; omit `packages/ee/`) | Replaces `kgoose` OAuth/connector layer with extensible MIT pieces for Google Workspace, Zoom, Slack, GitHub, Linear, Stripe, etc. |
| **Zero-Context Secret Proxy** | **Custom Rust Proxy** (inspired by **mitmproxy**) + **AWS KMS** | `mitmproxy/mitmproxy` (reference) | MIT | Purpose-built Rust/Tokio outbound HTTP & MCP secret-injection proxy + AWS KMS envelope encryption in Postgres + AWS STS `AssumeRole` broker (avoids MPL/BSL vault licenses completely). |
| **Built-in Agentic Browser** | **Playwright MCP** + **Chrome DevTools MCP** + **Stagehand** | `microsoft/playwright-mcp`, `ChromeDevTools/chrome-devtools-mcp`, `browserbase/stagehand` | Apache-2.0 / Apache-2.0 / MIT | Drives embedded Chromium/CDP pane with accessibility trees, visual DOM inspection, network/console telemetry, and natural-language `act`/`extract`/`observe` primitives. |
| **Multiplayer Canvas & Presence** | **Yjs** + **Hocuspocus** | `yjs/yjs` / `ueberdosis/hocuspocus` | MIT / MIT | CRDT state sync & real-time awareness (online employees, live cursors, active room/repo indicators) layered onto Berd's Home Canvas and Design Canvas. |
| **Real-Time Chat & Channels** | **Centrifugo** (with **Google Meet & Zoom** first-class integrations for video huddles & customer calls) | `centrifugal/centrifugo` | MIT | Low-latency WebSocket pub/sub for Slack-like channels, DMs, threads, typing indicators, and streaming multi-viewer agent turns; delegates video/customer meetings to Google Meet & Zoom APIs so no self-hosted video SFU/TURN cluster is required. |
| **Product UI Design Canvas** | **Onlook** | `onlook-dev/onlook` | Apache-2.0 | Visual AI-first React/Tailwind live-code canvas—inspect, edit, and preview interactive product screens using real design-system tokens before opening a PR. |
| **Marketing Ad & Freeform Canvas** | **Konva (`react-konva`)** + **Excalidraw** | `konvajs/konva` / `excalidraw/excalidraw` | MIT / MIT | Multi-artboard high-DPI ad layout editor (Meta/LinkedIn/Google/App Store batch export, smart text/logo/CTA binding) + lightweight diagramming. |
| **Brand & Design Tokens** | **Style Dictionary** | `amzn/style-dictionary` | Apache-2.0 | Compiles canonical W3C DTCG `brand/tokens.json` in the Brain into CSS variables, Tailwind config, React themes, and ad-studio style presets. |
| **Freeform Task Notepad & Boards** | **Tiptap Core** + **ProseMirror** + **dnd-kit** | `ueberdosis/tiptap` / `clauderic/dnd-kit` | MIT / MIT / MIT | Powers the flexible freeform Daily Notepad with custom live two-way DB-synced `TaskNodeView` blocks at cursor, universal `@` mentions, and Asana-style Kanban/List drag-and-drop. |

### 3.2 Explicitly Excluded Projects (License Guardrail)

| Project | License | Reason Excluded |
|---|---|---|
| `tldraw` | Custom Commercial | Requires paid commercial license key in production. |
| `HashiCorp Vault` | BSL 1.1 | Source-available, not permissive OSS. |
| `OpenBao` | MPL-2.0 | Weak file-level copyleft (stricter than Apache-2.0); unnecessary when KMS-encrypted Postgres + Rust proxy is simpler and Apache-2.0 clean. |
| `Nango` | Elastic License 2.0 (ELv2) | Restricts managed/commercial service hosting. |
| `Inngest` (server) | DOSP (3-yr delay) | Fair-source server; Hatchet (MIT) and Temporal (MIT) are permissive day one. |
| `Windmill` / `Matrix Synapse` | AGPL-3.0 | Strong network copyleft. |
| `n8n` | Sustainable Use License | Non-OSI source-available. |
| `Infisical EE` / `Activepieces EE` / `Mastra EE` | Dual / Proprietary EE | Only MIT/Apache-2.0 core modules may ever be imported; enforce via CI license audit (`cargo-deny` + `pnpm licenses`). |

---

## 4. System Architecture

Berd HQ supports a **Hybrid Desktop + Web Portal** architecture:
- **Client Shell:** Berd's existing **Tauri 2 + React 19** desktop app (preserving local repo speed, native Voice/Berd Call, local SSH/worktrees, and OS integration) compiled simultaneously as a **Web Portal** (via a thin transport abstraction over Tauri `invoke` vs. HTTPS/WSS) so non-engineering staff (HR, Finance, Marketing, Execs) can log in from any browser with zero install.
- **Control Plane (`berd-hq-server`):** Single deployable service cluster (TypeScript/Rust services + Postgres + Redis/Centrifugo + S3) that owns identity, RBAC, Slack-like messaging, presence, Artifact Store metadata, Brain sync coordination, Credential Vault, Hatchet scheduler, and Model Gateway.
- **Execution Plane (Local + Cloud Sandboxes):** Agents run over **ACP** either on the employee's local desktop (for local repo coding via `goose`, `claude-acp`, `codex-acp`, `opencode`, `pi-acp`) or in ephemeral cloud containers (OpenHands-style per-task sandboxes for scheduled routines, meeting ingestion, browser QA, and non-technical employees).

```mermaid
flowchart TB
  subgraph Clients["Clients (Desktop Tauri 2 + Web Portal)"]
    UI["Berd HQ React 19 UI\nCanvas · Channels · Code · Design · Browser · Artifacts"]
    LocalACP["Local ACP Harnesses\nGoose · Claude · Codex · OpenCode · Pi"]
    BrowserPane["Embedded Chromium / CDP Pane\nPlaywright MCP · Stagehand"]
  end

  subgraph ControlPlane["Berd HQ Control Plane"]
    Auth["Auth & RBAC\nOIDC/SAML · Org/Team/Role Scopes"]
    Realtime["Realtime Hub\nCentrifugo (Chat) · Hocuspocus/Yjs (Canvas & Presence)"]
    BrainSvc["Brain Sync & Search Service\nGitoxide · Tantivy · LanceDB"]
    CredProxy["Zero-Context Credential Broker\nHTTP/MCP Proxy · AWS STS AssumeRole · Scrubber"]
    ModelGW["Multi-Subscription Model & Media Gateway\nPortkey/Bifrost · Claude · Gemini · OpenAI · ElevenLabs · Seedance"]
    Scheduler["Routines & Cron Engine\nHatchet (MIT)"]
    Ingest["Ingestion Workers\nVexa (Zoom/Meet) · Activepieces MIT (SaaS)"]
    ArtifactDB["Artifact & Repo Registry\nPostgres + Ad-Hoc Preview Runner"]
  end

  subgraph Storage["Durable Storage & External Systems"]
    BrainGit["Hidden Company Brain Git Repo\n(Markdown Source of Truth)"]
    ProductRepos["Company Product Git Repos\n(web, app, backend, infra, dashboards/*)"]
    S3["S3 Object Storage\nRecordings · Designs · Media · Traces"]
    ExternalAPIs["External SaaS & Cloud\nAWS · GitHub · Zoom · Google · Stripe · Meta Ads"]
  end

  UI <--> Auth
  UI <--> Realtime
  UI <--> ArtifactDB
  UI <--> LocalACP
  UI <--> BrowserPane

  LocalACP <--> BrainSvc
  LocalACP <--> CredProxy
  LocalACP <--> ModelGW
  BrowserPane <--> LocalACP

  Scheduler --> LocalACP
  Ingest --> BrainSvc
  Ingest --> S3
  BrainSvc <--> BrainGit
  BrainSvc <--> S3
  ArtifactDB <--> ProductRepos
  ArtifactDB <--> S3
  CredProxy <--> ExternalAPIs
```

---

## 5. The Company Brain (Federated Multi-Repo Git + S3 + Universal Memory Tool)

### 5.1 Design Principle: Isolated Git Repos by Permission, Unified & Invisible to Users
Users never see branches, `git pull`, merge conflicts, or commit hashes. They simply talk to agents, hold meetings, make decisions, and edit docs.

**Why Federated Repos (Not One Monolith Repo):** Git cannot enforce folder-level read permissions inside a single cloned repository — anyone with a local clone of a monolithic repo has its full object store and commit history on disk. Instead, Company Brain is a **federation of separate Git repositories grouped by security boundary**, hosted **server-side** by `BrainSvc` (never cloned to employee laptops), and merged into one seamless virtual Brain view for whoever has permission:

### 5.2 Federated Brain Repositories & Taxonomy

| Brain Repo | Visibility & Git/S3 Boundary | Contents |
|---|---|---|
| **`brain-public`** | **Public** — All employees & public agents | `BRAIN.md`, `company/strategy/`, `brand/` (`BRAND.md`, `tokens.json`, `components/`, `campaigns/`), `decisions/`, public `meetings/`, public `projects/`, `playbooks/`, `people/`, `agents/` |
| **`brain-finance`** | **Private** — Finance & Execs + `@finance`, `@ceo` | Monthly P&L summaries, runway models, payroll, invoices, board decks, `#finance-private` memory (`s3://<bucket>/finance/` + dedicated KMS key) |
| **`brain-hr`** | **Private** — HR & Execs + `@hr`, `@ceo` | Compensation bands, performance reviews, candidate rubrics, onboarding records (`s3://<bucket>/hr/` + dedicated KMS key) |
| **`brain-security`** | **Private** — Security & Infra + `@security` | Threat models, IAM audits, SOC2 evidence, incident postmortems, `#soc2-type-ii` memory |
| **`brain-channel-<slug>`** *(auto for private channels)* | **Private** — Only invited members & agents of that channel | Scoped specs, decisions, and meeting notes for confidential channels/projects (never mixed into `brain-public`) |
| **`brain-user-<handle>`** | **Private** — Only that individual employee | Personal `My day` historical daily notes and private employee email ingress summaries (`s3://<bucket>/users/<handle>/`) |

Inside each Brain repo, knowledge follows a consistent plain-Markdown structure:

```text
<brain-repo>/
├── INDEX.md                      # Scope summary, owners, active priorities
├── meetings/YYYY/MM/             # Auto-ingested Zoom/Meet/Teams notes, transcripts, action items, S3 video refs
├── emails/YYYY/MM/               # Scoped email ingress summaries referencing raw .eml & attachments in S3
├── decisions/                    # ADR & business decision records
├── projects/<slug>/              # OVERVIEW.md, ARCHITECTURE.md, specs/
└── playbooks/                    # Reusable SOPs & routine runbooks
```

> **Hard Isolation Invariant:** Sensitive Brain repos (`brain-finance`, `brain-hr`, `brain-security`, private channel repos, and `brain-user-*`) are **never** cloned onto employee laptops. Every `brain_search`, `brain_read`, `brain_remember`, and `brain_fetch_blob` call runs server-side against **`user_permissions ∩ agent_permissions`**, querying only the per-repo Tantivy/LanceDB indexes both the user and the agent are authorized to access.

### 5.3 Invisible Sync & Conflict-Free Writes
- **Read path:** `BrainSvc` maintains server-side bare Git mirrors via **Gitoxide** plus isolated per-repo **Tantivy** (BM25) and **LanceDB** (vector) indexes. Employees and agents query via `brain_*` MCP tools and the portal UI; product code repos (`costcertified-js`, `website`, etc.) are cloned locally (or into ephemeral OpenHands sandboxes) only for engineers who have Git permission on those specific repos.
- **Write path:** Agents and UI editors never `git push` directly to `main`. They call `brain_remember` / `brain_write`, which routes the write to the target Brain repo (`brain-public`, `brain-finance`, `brain-channel-<slug>`, etc.) via `BrainSvc`:
  1. `BrainSvc` verifies `user_permissions ∩ agent_permissions` on the target Brain repo and applies the patch onto an isolated worktree branch (`mem/<agent-or-user>/<ulid>`).
  2. Runs automated validation (YAML frontmatter schema check, secret-leak scan via redactor, broken `brain-blob://` check).
  3. Fast-forwards or 3-way merges into `main` (append-only logs and distinct files merge cleanly; overlapping Markdown edits auto-resolve via a deterministic structured merge or semantic fallback, with full git history preserved for one-click revert).
  4. Re-indexes changed files incrementally inside **that repo's isolated Tantivy + LanceDB index** and broadcasts a sync event only to authorized subscribers.

### 5.4 S3 Large-File Reference Protocol (`brain-blob://`)
Git stays fast and lightweight because binaries never enter Git:
- Any file > 256 KB or binary (Zoom MP4, Meet audio, raw `.eml`, high-res PNG/PSD, PDF contract, Playwright trace ZIP, Seedance video) is uploaded to S3 via `brain_upload_blob` under the owning Brain repo's S3 prefix (content-addressed SHA-256 + ULID metadata record in Postgres with `brain_repo_id` ACL and optional per-tier KMS key).
- Inside Markdown, it is referenced deterministically:
  ```markdown
  ![Q4 Launch Recording](brain-blob://01JQ9X7M2K8V4R1N6P3T5W8Y0Z?kind=video/mp4&duration=2840s)
  ```
- When rendered in the UI or fetched by an authorized agent (`brain_fetch_blob`), `BrainSvc` verifies `user_permissions ∩ agent_permissions` on the blob's owning `brain_repo_id` and mints a short-lived (5-minute) S3 presigned URL (or extracts text/keyframes on demand so video/PDF content doesn't blow up model context).

### 5.5 Universal `brain` MCP Toolset (Injected into Every Agent & Harness)
Every harness (`goose`, `claude-acp`, `codex-acp`, `opencode`, `pi-acp`, cloud workers) automatically receives the built-in `brain` MCP server:

| Tool | Purpose |
|---|---|
| `brain_search(query, filters?, mode="hybrid", limit?)` | Hybrid Tantivy BM25 + LanceDB vector search across Markdown, transcripts, decisions, and artifact metadata. |
| `brain_read(path, line_range?)` | Read a Brain document with frontmatter and resolved blob summaries. |
| `brain_remember(category, title, content, tags, links?, confidence?)` | **Primary memory tool:** Creates or updates a structured Markdown note in the appropriate Brain folder, commits, and pushes automatically behind the scenes. |
| `brain_list(prefix, updated_since?)` | Browse Brain structure and recent changes. |
| `brain_upload_blob(local_path, mime_type, description)` | Uploads large file/media to S3 and returns a `brain-blob://<ulid>` reference. |
| `brain_fetch_blob(blob_id, transform?)` | Fetches a presigned URL or derived text/thumbnail/transcript for an S3 blob. |

### 5.6 First-Class Integration Classes & Automated Meeting Ingestion
Rather than treating third-party tools as one-off webhooks, Bolster HQ organizes connections into **First-Class Integration Classes** under `Settings → Integrations`—so any provider inside a class plugs into the same unified portal workflows:

| Integration Class | First-Class Providers | Shared Portal Capability |
|---|---|---|
| **Meetings** | **Zoom**, **Google Meet**, **Microsoft Teams** | 1-click launch from any Channel/DM **Huddle** menu, external customer invite links, automatic S3 recording archival, and Company Brain transcript/task ingestion. |
| **Git & version control** | **GitHub**, **GitLab**, **Bitbucket**, **Self-hosted Git (SSH)** *(multi-account / multi-org)* | Connect multiple Git organizations, accounts, and memberships simultaneously to back **Company Brain** plus any number of product, backend, website, infrastructure, and ad-hoc artifact repositories (worktrees, PRs/MRs, CI checks). |
| **Finance & billing** | **Stripe**, **Mercury**, **QuickBooks** | Read-only revenue, cash, and accounting telemetry for `@finance` and live dashboards. |
| **Ad platforms** | **Meta Ads**, **Google Ads**, **LinkedIn Ads**, **TikTok Ads** | First-class publishing from Design canvas, live spend/ROAS/CPA sync, CAPI purchase event feedback, and budget/variant controls for `@ads-optimizer`. |
| **Testing & attribution** | **PostHog** (MIT), **Stripe Revenue Attribution**, **Google Analytics 4** | A/B creative & landing-page experiments, holdout tests, statistical significance, and end-to-end attribution to real closed sales & LTV. |
| **Email & calendar** | **Apple** (iCloud Mail & Calendar), **Google** (Gmail & Google Calendar), **Microsoft** (Outlook & Microsoft 365) | Connect employee and team accounts to automatically sync emails, calendars, attendees, and scheduled meetings (auto-matching Zoom, Google Meet, and Teams calls for capture into S3 & Company Brain). |

- **Git & Version Control Class — Multiple Accounts, Memberships & Repos:**
  - Supports attaching **multiple independent Git connections/memberships** at once (e.g., `GitHub · Bolster Org`, `GitHub · Client/Product Org`, `GitLab · Internal Infra`, `Bitbucket`, or `Self-hosted SSH`), each with its own GitHub App / OAuth / SSH deploy credentials stored in the zero-context Credential Vault.
  - **Federated Backing for Company Brain + Product Repos:** Admins configure isolated Brain repos by security tier (`brain-public`, `brain-finance`, `brain-hr`, `brain-security`, plus private-channel and per-user Brain repos — kept server-side so restricted files are never cloned to employee laptops) alongside any number of product, API, website, infrastructure, and ad-hoc artifact repositories across any connected Git account under `Settings → Repositories`.

- **Meetings Class — S3 Archival & Retention Policy:**
  - Every recorded **Zoom**, **Google Meet**, and **Microsoft Teams** meeting is archived directly to S3 (`s3://<org-bucket>/meetings/`) and referenced in Markdown via `brain-blob://<ulid>`.
  - **Configurable Retention (`Settings → Integrations` & `Settings → Storage & S3`):** Admins choose when archived meeting recordings expire via S3 lifecycle rules (`Never` | `30 days` | `90 days` | `1 year` | `3 years`). **Default is `Never` (keep indefinitely).**
  - **1-Click Launch & Customer Invites:** Clicking **Huddle** at the top right of any Channel or DM lets users start a **Google Meet**, **Zoom**, or **Microsoft Teams** call, post a live join card into the thread, or copy a ready-to-send guest link for external sales/onboarding calls—no self-hosted video SFU infrastructure needed.
  - **Automatic Capture:** Connect provider cloud-recording/transcript webhooks (Zoom OAuth, Google Workspace Meet API, Microsoft Graph Teams API) or deploy **Vexa** (Apache-2.0) self-hosted meeting bot to join scheduled calls automatically.
- **Email & Calendar Class — Email Ingress to S3/Brain & Optional AI Email Monitor:**
  - **S3 Archival & Brain Context:** Incoming emails (raw `.eml` + attachments) from connected **Apple**, **Google**, and **Microsoft** accounts (or inbound team addresses like `sales@`, `support@`, `finance@`) are archived directly to S3 (`s3://<org-bucket>/emails/`) with configurable retention (defaulting to **`Never`**) and indexed into **Company Brain** (`emails/YYYY/MM/YYYY-MM-DD_<slug>.md` with `brain-blob://<ulid>` pointers). Strict RBAC applies: individual employee mail stays private to that user's scoped Brain namespace unless explicitly shared or routed from a shared company inbox.
  - **Toggleable AI Email Monitor Assistant (`On` / `Off`):** Runs independently of email archival/ingress. When turned on, an event-driven AI Email Monitor routine interprets incoming emails as they arrive—detecting customer requests, deadlines, procurement/security questions, or invoice variances—and automatically creates live synced tasks in Postgres `tasks` (assigned to the recipient or relevant `@agent` in `My day` and the linked Channel) without requiring manual triage. Can be toggled on or off anytime in `Settings → Integrations` or `Settings → Routines & cron`.

- **Ingestion Pipeline (Hatchet workflow):**
  1. Recording audio/video archived to S3 (`meetings/` prefix with active retention policy) → `brain-blob://<ulid>`.
  2. Diarized transcript produced (provider native transcript or Vexa + Whisper/Parakeet fallback).
  3. Summarizer agent extracts: attendees (linked to `people/*.md`), key decisions (linked to `decisions/`), action items (assigned to humans or agents), and topic tags.
  4. Commits `meetings/YYYY/MM/YYYY-MM-DD_<slug>.md` to Brain via `brain_remember` and posts a concise recap card in the linked project channel.

---

## 6. Multi-Harness Engine & Multi-Subscription Model/Media Pool

### 6.1 Multi-Subscription Provider & Media Registry
Organizations and individual employees can attach **multiple AI subscriptions and API accounts** in `Settings → Models & Subscriptions`:

| Category | Supported Providers | Capabilities Exposed |
|---|---|---|
| **Coding & Reasoning LLMs** | Anthropic (Claude API + Claude Max/Pro CLI via `claude-acp`), Google (Gemini API + Vertex), OpenAI (API + ChatGPT/Codex CLI via `codex-acp`), AWS Bedrock, Ollama/vLLM | Chat, code, planning, long-context synthesis, vision, structured output |
| **Voice & Audio** | **ElevenLabs** (TTS, voice cloning, SFX, dubbing), OpenAI Audio, Local Parakeet/Siri/Pocket | Voice calls, marketing ad voiceovers, product demo narration, audio assets |
| **Video Generation** | **Seedance** (text-to-video, image-to-video), plus pluggable video providers | Marketing video ads, social reels, UI motion concepts saved straight to S3 |
| **Image Generation** | Imagen / Gemini Image, GPT Image, Flux (local/API) | Ad creatives, hero illustrations, product mockups, custom agent gloopies |

**Multi-Subscription Routing (Portkey/Bifrost MIT Gateway):**
- Multiple credentials per provider (e.g., `Claude Org Tier-4`, `Claude Dev Backup`, `Gemini Enterprise`, `OpenAI Marketing Pool`) with **pool priority, rate-limit failover, cost attribution per team/agent/project, and monthly hard budget caps**.
- Extends Berd's existing `Auto` routing (`docs/auto-model-routing.md`) so users and agents can select semantic tiers (`auto:fast`, `auto:coding`, `auto:deep-reasoning`, `auto:creative-video`, `auto:voiceover`) and always inspect *"Why this model?"*.

### 6.2 Categorized Harness Registry & Per-Agent Selection
In `Settings → Agents & harnesses`, available harnesses are organized by purpose so any company agent can pick the right engine via a grouped dropdown:

| Harness Category | Available Harnesses (License) | Purpose |
|---|---|---|
| **Coding** | **OpenCode** (`MIT`, *default*), **Codex CLI** (`Apache-2.0`), **Claude ACP** *(optional local bridge)*, **OpenHands** (`MIT`), **Pi** (`MIT`) | Multi-repo code editing, Plan/Build workflows, LSP intelligence, sandboxed security audits, and containerized background PR/test runs. |
| **Design & UI** | **Onlook** (`Apache-2.0` code), **Open Design** (`Apache-2.0`), **UICanvas** (`MIT`) | Visual canvas over live React/Tailwind components, collaborative multi-screen UI generation, and MCP artboard previews. |
| **Operations & general** | **Goose** (`Apache-2.0`, *default org engine*) | Company Brain memory, MCP workflows, executive briefs, finance, HR, and cross-agent orchestration. |
| **Media & ads** | **Ad Studio** (`Konva` MIT + `Seedance` + `ElevenLabs`) | Brand-locked multi-size ad batches, video cuts, and voiceovers. |
| **Browser & QA** | **Playwright MCP + Stagehand** (`Apache-2.0` / `MIT`) | Interactive and automated staging web-app verification and trace capture. |

### 6.3 Cross-Harness Agent-to-Agent Calling (`agent_call`)
Every agent in Berd HQ is registered in the **Org Agent Directory** with a canonical handle (`@coder`, `@designer`, `@security`, `@finance`, `@hr`, `@coo`, `@ceo`, `@marketing`) and a configured harness + model profile.
- An agent running on **Claude Code** (`claude-acp`) can invoke `@designer` (running on **Goose + Gemini + Onlook/Image tools**) or `@marketing` (running with **Seedance + ElevenLabs**) via a standard MCP tool:
  - `agent_call(target_agent, task, context_refs, mode="sync"|"async", budget_usd?)`
  - `agent_handoff(target_agent, thread_id, summary)`
- Under the hood, this upgrades Berd's `berdctl session create/send` into a structured, authenticated control-plane RPC that preserves Berd's `LAWS/CHAT.md` subagent attribution requirement (every delegated task renders in the parent transcript with the called agent's avatar, role, harness, and live status).

---

## 7. Pre-Programmed Company Agent Roster

Every new Berd HQ workspace boots with **8 pre-configured, customizable company role agents** (stored as Markdown + policy specs in `org-brain/agents/`), each with curated skills, Brain read/write scopes, credential policies, and escalation rules:

| Agent | Default Harness & Model Tier | Core Pre-Programmed Capabilities | Brain Scope | Credential & Approval Policy |
|---|---|---|---|---|
| **CEO** (`@ceo`) | Goose / `auto:deep-reasoning` | Strategic synthesis, OKR tracking, board/investor updates, cross-functional priority alignment, executive morning brief, delegating initiatives to `@coo` and functional leads. | Read all non-HR-private; write `company/strategy/`, `decisions/`. | Read-only analytics/KPIs; **HITL required** for external comms or org-wide announcements. |
| **COO** (`@coo`) | Goose + `berd-orchestrator` / `auto:balanced` | Operational cadence, sprint & project tracking, meeting action-item follow-through, routine/cron oversight, cross-team bottleneck alerts, vendor ops. | Read all ops/projects/meetings; write `projects/`, `playbooks/`. | Linear/Jira/Calendar/Slack read+draft; **HITL** for vendor spend or schedule changes. |
| **Coder** (`@coder`) | `claude-acp` or `codex-acp` or `opencode` / `auto:coding` | Full-stack multi-repo engineering, PR creation & review, bug reproduction via built-in browser, CI triage, architecture docs, ad-hoc dashboard repo scaffolding. | Read `projects/`, `brand/tokens.json`, `decisions/`; write `projects/*/ARCHITECTURE.md`, `decisions/`. | Scoped GitHub PR tokens, staging AWS STS read/deploy; **HITL** for prod deploys or main-branch merges. |
| **Product Designer** (`@designer`) | Goose + Onlook/Konva tools / `auto:multimodal` | Interactive UI prototyping in Design Canvas, Design System token management, user-flow wireframes, accessibility & responsive audits via built-in browser, design-to-code handoff specs for `@coder`. | Read `projects/`, `meetings/`, `brand/`; write `brand/components/`, `projects/*/specs/`. | Image gen + S3 asset upload; **HITL** to publish breaking Design System token updates. |
| **Cybersecurity** (`@security`) | `codex-acp` or Goose / `auto:deep-reasoning` | PR security reviews, dependency/CVE audits, AWS IAM least-privilege checks, secret-leak scanning, threat modeling, SOC2 evidence collection, live web-app security probing in built-in browser. | Read all repos & `company/security/`; write `company/security/`. | Read-only AWS SecurityAudit STS role, GitHub security advisories; **never** granted write prod credentials. |
| **Finance** (`@finance`) | Goose + Python/SQL sandbox / `auto:deep-reasoning` | Cashflow & runway dashboards (ad-hoc Artifact Repos), SaaS & AI-spend tracking (wired into Model Gateway metrics), invoice reconciliation, budget variance alerts, hiring cost models. | Restricted ACL: `company/finance/**` (Finance role + Execs only). | Read-only Stripe/QuickBooks/banking aggregators via zero-context proxy; **strictly read-only**—no payment execution. |
| **HR** (`@hr`) | Goose / `auto:balanced` | Job description drafting, interview rubric generation, candidate pipeline summaries, employee onboarding checklists (auto-provisioning Berd HQ workspace/Brain intro), policy Q&A. | Restricted ACL: `company/hr/**` (HR role + Execs only). | ATS/HRIS read + draft via zero-context proxy; PII redaction enforced on all non-HR channels. |
| **Marketing** (`@marketing`) | Goose + Ad Studio + Seedance + ElevenLabs / `auto:multimodal` | Multi-size ad creative batches in Design Canvas, video ads (Seedance), voiceovers (ElevenLabs), landing page copy, campaign briefs, competitive monitoring routines. | Read `brand/`, `projects/`, `meetings/`; write `brand/campaigns/`. | Ad-platform draft upload; **HITL required** before publishing ads. |
| **Ads Optimizer** (`@ads-optimizer`) | `claude-acp` or Goose / `auto:deep-reasoning` | Direct-response conversion & sales optimization across Meta, Google, LinkedIn, and TikTok Ads; evaluates A/B test statistical significance via PostHog + Stripe revenue attribution; detects creative fatigue; recommends & executes (within spend caps) budget reallocations, winner scaling, loser pausing, and fresh creative briefs to `@marketing` / `@designer`. | Read `brand/campaigns/`, ad & attribution dashboards, `company/finance/`; write `brand/campaigns/experiments/`. | Scoped Ad Platform + PostHog + Stripe attribution handles via zero-context proxy; configurable daily spend guardrails & **HITL approval** for budget increases above threshold. |

---

## 8. Zero-Context Credential Vault & AWS Credentials

### 8.1 The Zero-Context Invariant
> **Invariant:** Raw secrets (API keys, OAuth access/refresh tokens, database passwords, AWS secret keys/session tokens) **MUST NEVER** appear in an LLM prompt, system instruction, tool arguments, tool stdout, transcript, or Brain Markdown file.

### 8.2 How Zero-Context Injection Works
1. **Vault Storage:** Secrets are stored encrypted in Postgres using **envelope encryption** (per-secret DEK wrapped by AWS KMS or local HSM/master key) with strict RBAC (`org`, `team`, `agent-role`, `user`, `allowed_hosts`, `allowed_methods`).
2. **Opaque Capability Handles:** When a session starts, the agent's manifest lists only *handles* and allowed domains:
   ```yaml
   credentials:
     - handle: cred://stripe/readonly
       domains: ["api.stripe.com"]
       methods: ["GET"]
     - handle: cred://github/app-repos
       domains: ["api.github.com", "github.com"]
       scopes: ["contents:write", "pull_requests:write"]
   ```
3. **Edge Injection (Two Mechanisms):**
   - **MCP Tool Execution:** MCP servers run inside the trusted broker boundary; the agent passes `credential_ref: "cred://stripe/readonly"`, and the broker resolves the token in memory to call Stripe—returning only the sanitized response.
   - **Sandbox Outbound HTTP Proxy (for `curl`, scripts, SDKs, CLI tools):** Inside agent sandboxes, environment variables hold **ephemeral placeholder tokens** (`BERD_PLACEHOLDER_<hmac>`). All outbound egress routes through the **Rust Credential Proxy**, which verifies destination hostname + method + policy, swaps the placeholder with the real secret on the wire, and **scrubs** any echo of the real secret from HTTP responses and subprocess stdout/stderr before returning to the agent.

### 8.3 AWS Credentials Architecture
Long-lived IAM Access Keys (`AKIA...`) are disallowed by default.
- **Company AWS Integration:** Configured via **IAM Role Trust (OIDC / Cross-Account External ID)** or **AWS IAM Identity Center**.
- **Per-Task Short-Lived Credentials:** When an authorized agent (e.g., `@coder` deploying staging, `@security` running IAM audit) needs AWS access:
  1. Policy check verifies `agent_role ∩ driving_user ∩ environment` (production mutations require explicit HITL approval).
  2. Credential Broker calls `sts:AssumeRole` with a **15-minute TTL** and an inline **Session Policy** scoped to the exact task/prefix (e.g., `s3:PutObject` on staging bucket only) plus `SourceIdentity = <user>:<agent>:<session_id>` for CloudTrail attribution.
  3. Inside the sandbox, `AWS_CONTAINER_CREDENTIALS_FULL_URI` points to the local broker endpoint—AWS CLI/SDKs automatically sign SigV4 requests using a signing proxy or isolated sidecar without exposing credentials to chat context, and every AWS API call is logged to the Berd HQ Audit Log.

---

## 9. Multi-Repo Software Workspace & Collaborative Artifact Store

### 9.1 Company Product Repos
- **Org Repo Registry:** Connect GitHub/GitLab orgs so every software repo (`company-web`, `company-app`, `company-api`, `company-infra`) is registered once with branch protection rules, CI checks, staging URLs, and owning teams.
- **Multi-Repo Sessions:** Building on Berd's `attachProjectFolder`, any chat, channel, or task can link **multiple repos + the Brain** simultaneously (e.g., `@coder` reads a spec in Brain, edits `company-api` and `company-web` in parallel isolated git worktrees, tests both in the built-in browser, and opens coordinated PRs).

### 9.2 Customizable Dashboard Framework, Pre-Built Templates & Artifact Store
- **One Customizable Widget-Grid Framework (Backed by Git Repos):** Every dashboard—whether a standard pre-built template or a custom dashboard built from scratch—runs on the same composable widget-grid framework (`artifacts/<slug>` Git repo + live MCP/Integration queries + Postgres layout state). Users can add, remove, reorder, or remix widgets (`KPI cards`, `A/B test tracker`, `Ad channel ROAS table`, `@ads-optimizer plays`, `Conversion funnel`, `Runway & AI spend`, `Custom markdown/chart blocks`) or ask any `@agent` to scaffold new custom widgets.
- **One-Click Pre-Built Standard Templates:** Teams can drop in production-ready templates immediately and customize them freely:
  - **Ad Performance & A/B Testing (Standard Pre-Built):** Connects directly to the **Ad platforms** + **Testing & attribution** integration classes—displaying blended ROAS, CPA, verified conversions, attributed Stripe sales, live A/B creative tests (confidence + 1-click *Scale winner* / *Open in Design canvas*), platform breakdowns, and live **`@ads-optimizer`** conversion plays.
  - **Runway & AI Spend** (`@finance`), **Sales & Conversion Funnel** (`@coo`), **Engineering & Deploys** (`@coder`), plus **Blank Custom Dashboard** for anything else.
- **Collaborative Artifact Store (Postgres + S3 + Git):**
  - Searchable, filterable org library of every dashboard, spec, prototype, ad campaign, security report, and deck.
  - Supports **live data refresh** (wired to scheduled Hatchet routines or read-only MCP queries), **multiplayer viewing & inline pinned comments** (with `@agent` / `@person` mentions), **forking/remixes**, **version diffing**, and **one-click pinning to the Company Canvas**.

---

## 10. Cron Jobs, Routines & Event-Driven Automation

Replaces Berd's Block-only `kgoose` automations (`src-tauri/src/commands/automations.rs`) with **Hatchet (MIT)** while preserving and upgrading Berd's existing `src/features/automations/` UI and `AutomationOutputWidget`:
- **Trigger Types:** Cron schedules (`0 8 * * 1-5`), webhooks (GitHub PR merged, Stripe invoice failed, Zoom recording ready, Sentry alert), Brain file-change triggers, and manual one-click runs.
- **Routine Anatomy:** Defined declaratively in `org-brain/playbooks/routines/<id>.yaml` (target agent, harness, prompt/workflow steps, credential handles, max dollar budget, timeout, output targets: Brain path + Slack-like channel + Canvas widget).
- **Operational Controls:** Pause/resume, dry-run, live streaming execution logs, automatic retry with exponential backoff, spend circuit-breaker, and human approval checkpoints before side-effecting steps.
- **Examples Out of the Box:**
  - *Daily 8:00 AM Executive Brief* (`@ceo` + `@coo`) → posts to `#leadership` + Canvas tile.
  - *Nightly Security & Dependency Audit* (`@security`) → scans all product repos, writes report to `company/security/`, pings `#engineering` if critical.
  - *Weekly Runway & AI Spend Report* (`@finance`) → refreshes Finance Dashboard artifact.
  - *Post-Meeting Brain Ingestion* (webhook) → ingests Zoom/Meet recordings automatically.

---

## 11. Collaborative Workspace: Multi-User Canvas, Presence & Slack-Like Chat

### 11.1 Multi-User Identity & RBAC
- Company login via OIDC/SAML (Google Workspace, Okta, GitHub, email magic link).
- Roles: `Owner`, `Admin`, `Member`, `Guest/Contractor` + Department Groups (`Engineering`, `Design`, `Marketing`, `Finance`, `HR`, `Leadership`).
- Effective tool/data access follows Berd HQ's intersection law: **Effective Access = Agent Role Profile ∩ Triggering User's RBAC**.

### 11.2 Multiplayer 2D Spatial Doll Canvas (Keeping & Expanding Berd's 2D Canvas)
Berd's existing freeform 2D `Home` widget canvas (`src/features/home/ui/WidgetCanvas.tsx`, `AgentPinWidget.tsx`)—where each agent appears as an interactive little 2D character doll placed freely alongside sticky notes, labels, project artifacts, and live chat cards with a floating bottom composer—is preserved and upgraded with **Yjs + Hocuspocus (MIT)**:
- **Multiple Shared 2D Canvases:** Company HQ Floor (default), plus per-team/per-project canvases (`Engineering`, `Product Launch Q1`, `Marketing Studio`) and each user's personal canvas.
- **2D Agent Dolls & Live 2D Employee Dolls Side-by-Side:**
  - **Agent Dolls:** Each of the 8 company role agents (`@ceo`, `@coo`, `@coder`, `@designer`, `@security`, `@finance`, `@hr`, `@marketing`) stands on the 2D canvas as a distinct 2D character doll (custom Bolster-styled character/gloopy) with an idle/working animation (4 animated dots when working, quiet blue dot when unread), harness badge, and click-to-tag in the floating bottom composer.
  - **Logged-In Employee Dolls:** Every logged-in real person appears right on the same 2D canvas as a customizable **2D human character doll** (with a Level Yellow presence ring at their feet and a compact live speech/activity bubble above their head showing exactly what they are using—e.g., *"Coding `costcertified-js` w/ `@coder`"*, *"Checkout v3 · Design canvas"*, *"Batching 12 ads · Seedance"*). Dolls can be dragged freely to zones on the canvas or auto-drift near the zone/project/agent they are currently working in.
  - **One-Click Doll Actions:** Click any employee doll to **DM**, **Jump to their active screen/artifact**, or **Start a Google Meet / Zoom Huddle**; click any agent doll to **Tag `@agent` in the floating canvas composer**, **Open direct chat**, or **Inspect Brain memory**.
- **Canvas Widgets:** Keeps all Berd widgets (`AgentPin`, live `ChatCanvasCard`, `ChatPin`, `PromptPin`, `AutomationOutput`, `StickyNote`, `Checklist`, `Label`, `ProjectArtifact`) and adds `PersonDollWidget` (live presence doll), `LiveDashboardEmbed`, and `DesignFramePin`.

### 11.3 Slack-Style Navigation & Unified Channels (= Projects) + Direct Messages
Berd HQ uses a familiar **Slack-style sidebar** so every employee knows how to navigate on day one:
- **Top Workspaces:** `HQ canvas` (2D spatial canvas with people & agent characters) and `My day` (personal freeform notepad + synced daily task list).
- **Dedicated `Settings` Area (Bottom Sidebar Entry → Settings Sidebar):**
  - Clicking **`Settings`** at the bottom of the workspace sidebar switches the sidebar into a dedicated **Settings navigation sidebar** (with a `← Back to workspace` return button) grouped into:
    - **Workspace:** `General`, `Members & roles`, `Agents & harnesses`
    - **Knowledge & code:** `Company brain`, `Repos & artifacts` (customizable dashboards, pre-built templates, and artifact store), `Storage & S3`, `Repositories`
    - **Models & security:** `AI subscriptions`, `Vault & credentials`, `Routines & cron`, `Integrations`
- **`Channels` (Synonymous with Projects, with inline `+` Create Channel):**
  - **One Unified Concept:** A **Channel IS a Project**, and a **Project IS a Channel** (e.g., `#q1-checkout-launch`, `#soc2-type-ii`, `#q1-paid-acquisition`, `#engineering`, `#finance-private`).
  - Every Channel combines five integrated tabs under one roof, with **Huddle** and a right **Side panel** toggle button at the top right:
    1. **Messages:** Slack-style human + `@agent` conversation, inline threads, reactions, huddles, inline side-panel attachments, and a full message hover action bar (**Add reaction**, **Reply in thread**, **Forward**, **Create task**, **Ask agent**, and **`⋮` More actions** with **Edit message**, **Mark unread**, **Add to saved**, **Add a reminder**, **Turn off notifications for replies**, **Copy link**, **Copy message**, **Organize** [Pin / Save to memory / Save to Company brain], **Connect to apps**, and **Delete message**) (Centrifugo MIT + Postgres).
    2. **Tasks:** Asana-style task list & Kanban board (`dnd-kit` MIT) for this channel, assignable to people or `@agents` and two-way synced with every person's `My day` notepad.
    3. **Files & artifacts:** Channel files, design canvases, ad studios, live dashboards/artifacts, and Zoom/Meet recordings (S3). Clicking any design file or artifact opens it directly in the **Design canvas** tab of the right-hand dual side panel.
    4. **Memory:** The channel's scoped Company Brain docs (`projects/<channel-slug>/`), meeting summaries, and decisions.
    5. **Settings:** Slack-style **Public / Private** access control (when private, explicitly add or remove people and agents—uninvited users cannot see or open the channel, its files, tasks, or memory), linked product Git repos, and channel routines.
  - **Slack-Style Permissions on Channels & Agents:**
    - **Channels:** Can be created or toggled as **Public** (visible to all workspace members) or **Private** (marked with a lock icon and visible *only* to explicitly added people and agents across the sidebar, search, forward menus, tasks, and Brain memory).
    - **Agents:** Each company agent (`@finance`, `@hr`, `@security`, etc.) can likewise be set to **Public** (everyone can see, DM, and `@` mention) or **Private** (visible *only* to explicitly added people across `Direct messages`, 2D `HQ canvas` dolls, `@` mention autocomplete, and `My day` task assignment). Managed in `Settings → Agents & harnesses` or via the `Access` shortcut in an agent's DM.
  - **Tabbed Dual Side Panel:** Clicking the **Side panel** toggle button at the top right of any channel or DM opens a collapsible, resizable dual side panel beside your conversation with tabs for **Design canvas**, **Brand**, and **Browser**, plus a **`+`** button to open additional independent **Design canvas** tabs.
- **`Direct messages` (All People + All Agents):**
  - Directly beneath `Channels`, every real employee (with online status) and every company agent (`@coder`, `@designer`, `@ceo`, `@coo`, `@security`, `@finance`, `@hr`, `@marketing`) appears for instant 1:1 messaging.
- **Universal `@` Mention Engine (Every Text Field):**
  - Upgrades `src/features/chat/ui/mentionDetection.ts` into a portal-wide `@` autocomplete component active in **channel messages, DMs, `My day` notepads, canvas sticky notes, artifact comments, design annotations, and PR review notes**:
    - `@agent` → Invoke or loop in an AI agent directly in context.
    - `@person` → Notify/tag a human teammate.
    - `@brain:<path>` → Ground the prompt in a specific Brain doc or meeting transcript.
    - `@repo:<name>` / `@artifact:<name>` → Attach repo or live artifact context.
- **Universal Voice Transcription Mode (All Chats):**
  - Every chat composer across the app—**HQ canvas bottom composer**, **Channel & DM composers**, and **Thread reply inputs**—includes a one-click **Voice transcription** microphone toggle right beside `Send`/`Reply`.
  - Powered directly by Berd's existing local speech pipeline (Parakeet / Apple Speech / OpenAI transcription in `src-tauri/src/commands/openai_audio.rs`, with browser Web Speech fallback on the web portal), streaming live dictated text directly into the active composer with a pulsing waveform listening state and one-click stop so users can edit or send immediately.

---

## 12. Contextual Side Panels (Design Canvas, Brand System & Agentic Browser)

Rather than siloing Design Canvas, Brand System, and Agentic Browser as separate top-level sidebar destinations, Berd HQ treats them as a **tabbed Dual Side Panel** that slides open beside any active **channel, DM, agent session, or workspace**—matching the split conversation + live side-pane artifact pattern:
- **Summon from Context:** Click the **Side panel** button at the top right of any channel/DM (next to **Huddle**), or click any design file / artifact inside a channel's **Files & artifacts** tab or inline message attachment to open it straight into the side panel.
- **Multi-Tab Workspace (`Design canvas` · `Brand` · `Browser` · `+`):** Switch freely between **Design canvas**, **Brand**, and **Browser** tabs inside the dual side panel, close individual tabs, and click **`+`** to add additional independent **Design canvas** tabs (e.g., comparing two UI flows or keeping a Product Design canvas and a Marketing Ad Studio open side by side).
- **Live Chat-to-Panel Loop:** Talk to `@designer`, `@marketing`, `@coder`, or teammates in the left thread while watching artboards, ad batches, brand tokens, or browser QA steps update live in the right side panel—and click **"Approve & send to `@coder`"** or **"Sync tokens"** without leaving the thread.
- **Docked Split or Expanded Mode:** Users can toggle between a split dual-panel view, expand the side panel to focus width, or dismiss it to return to full-width channel work.

### 12.1 Built-in Agentic Browser (Side Panel)
A dockable Chromium/CDP side panel controllable from any coding session, PR thread, or project:
- **Shared Human + Agent Control:** Humans can browse normally (click, log into staging apps, inspect DevTools, take manual control at any moment via *"Take Control"* / *"Hand Back to Agent"* toggle).
- **Agent Automation Stack:** Powered by **Playwright MCP (Apache-2.0)** + **Chrome DevTools MCP (Apache-2.0)** + **Stagehand (MIT)** so agents can:
  - Navigate via accessibility tree & visual grounding (`act`, `extract`, `observe`).
  - Run automated visual & functional E2E tests against local dev servers (`localhost:*`) or staging preview URLs of the company's product repos.
  - Capture console errors, network failures, DOM snapshots, and full Playwright traces—automatically uploading traces/screenshots to S3 (`brain-blob://`) and attaching them to PR reviews or bug threads.
- **Security Guardrails:** Runs in isolated browser profiles per project/environment; integrates with the Credential Broker for test-account login without exposing passwords to LLM context; blocks unapproved production financial/destructive form submissions via HITL confirmation.

---

## 13. Brand / Design System & Dual-Mode Design Canvas (Contextual Side Panels)

### 13.1 Brand & Design System Panel (`Brand Hub`)
A contextual side panel (also accessible from `org-brain/brand/` and any Design Canvas or Project header) replacing the dev-only `src/features/design-system/` surface for end users, backed directly by `org-brain/brand/` + S3 + **Style Dictionary (Apache-2.0)**—and using the **Bolster Design System** (`costcertified-js/docs/design-system/`) in **both Light Mode and Dark Mode from day one** (Light: Pitch Black `#1C1A1B` + Level Yellow `#FBFF00` jolt on warm Cement `#F7F6F3`/`#F5F2ED` neutrals and Blue Print `#084BFF`; Dark: warm obsidian `#131213`/`#1D1B1C` surfaces + warm Cement ink `#F5F2ED` + Level Yellow `#FBFF00` jolt + dark-lifted Blue Print `#6694FF`; borderless elevated cards, crisp `0.2rem`/`0.375rem` radii, Space Grotesk headings + medium-weight Cera Pro body, light-stroke iconography, sentence-case labels everywhere with **no all-caps headers or eyebrows**, zero emoji):
- **Brand Identity:** Mission, positioning, voice & tone rules, approved/forbidden phrasing, ICP profiles (`brand/BRAND.md`).
- **Visual Assets (S3-backed):** Logos (SVG/PNG, light/dark/monochrome), typography files, brand photography, icon packs, sound logo / brand voice IDs (ElevenLabs).
- **Design Tokens (`brand/tokens.json` — W3C DTCG):** Color palettes (semantic + primitive), typography scale, spacing, radii, shadows, motion curves. Editing a token automatically previews across live components AND opens a synced PR/commit to product repos via Style Dictionary.
- **Component Library:** Interactive catalog of the company's actual UI components (buttons, cards, forms, modals, tables) with live prop controls and usage specs—automatically referenced by `@designer` and `@coder` so generated UI and ads are always 100% on-brand.

### 13.2 Dual-Mode Design Canvas
A single unified creative studio with two specialized modes on an infinite, multiplayer (Yjs) artboard canvas:

1. **Product Design Mode (powered by Onlook Apache-2.0 patterns + Live React Sandbox):**
   - Design real, interactive UI flows *before* engineering builds them—artboards render actual React + Tailwind components bound to the Brand Hub's live design tokens.
   - Click any element to tweak layout, spacing, color token, copy, or responsive breakpoint (`Desktop / Tablet / Mobile`), or drop an `@designer` comment pin directly on a frame (*"@designer make the pricing card hierarchy clearer and add an annual toggle"*).
   - **Design → Code Handoff:** Once teammates approve a frame on the canvas, click **"Send to `@coder`"** to generate an implementation PR against the real product repo with exact JSX/Tailwind + token diffs—zero translation loss.

2. **Marketing & Ad Studio Mode (powered by Konva/Fabric MIT + Image/Seedance/ElevenLabs):**
   - **Multi-Format Ad Batching:** Create a campaign brief or reference a product feature from Brain → `@marketing` generates dozens of synchronized ad variants across aspect ratios (**Meta 1:1 & 4:5**, **Stories/Reels 9:16**, **LinkedIn 1.91:1**, **Google Display**, **App Store screenshots**, **Video Ads via Seedance + ElevenLabs voiceover**).
   - **Brand-Locked Editing:** Artboards enforce Brand Hub fonts, palette, logo safe-zones, and contrast checks automatically.
   - **Collaborative Review & Export:** Teammates comment with `@marketing` for copy/visual iterations, approve winners, and export print/web/video bundles straight to S3 + Artifact Store (or push drafts to ad platforms via zero-context credentials).

---

## 14. Channel Tasks (Project Management) & Per-Person "My Day" Notepad

### 14.1 Channel = Project Task Engine (People + Agents)
Because **every Channel IS a Project**, project management lives natively inside each Channel's **Tasks** tab rather than in a separate disconnected app:
- **Channel Metadata:** Each Channel (`#q1-checkout-launch`, `#soc2-type-ii`, `#q1-paid-acquisition`) links directly to its Brain memory (`projects/<slug>/`), product Git repos, files, and owner in its **Settings** tab.
- **Tasks:** Every task is a durable database record (`tasks` table) with: `id`, `title`, `status` (`todo | in_progress | review | done`), `priority`, `due_date`, `channel_id` (nullable for personal/ad-hoc tasks), `assignee_id` (**a real employee OR an AI agent** like `@coder` or `@marketing`), `source` (`channel | notepad | meeting_ingest`), and `brain_links`.
- **Views:** Switch any Channel's **Tasks** tab between **List** and **Board** (`dnd-kit` MIT) views; assigning a task to an `@agent` kicks off an ACP run that posts updates back into the Channel's **Chat** tab.
- **Universal Agent Task Tools (MCP):** Every agent receives `task_create`, `task_update`, and `task_list` so meeting ingestion (Zoom/Google Meet) and `@coo` automatically turn captured action items into real, assigned tasks inside the right Channel and each employee's `My day` queue.

### 14.2 Per-Person "My Day" & Flexible Freeform Notepad Canvas
Every employee opens **`My day`** to their own personal daily view by default, with a compact searchable **choose-style People & Agents dropdown** in the header (scaling cleanly to 100+ employees plus all company agents) whenever they want to inspect a teammate's day or an agent's active task queue. It combines the structure of a synced task list with the fluid freedom of a daily scratchpad:

1. **Freeform Note-Taking Canvas (`Tiptap / ProseMirror` MIT):**
   - Write headings, freeform thoughts, scratch calculations, meeting bullets, and `@` mentions freely above, below, and *in between* tasks—no rigid table constraints.
   - **Task Insertion Is Fundamental:** A persistent **`+ Add task`** toolbar button (plus an inline `+ Task` gutter button on the active line, typing `[] `, or pressing `⌘⇧T` / `/task`) inserts a **live Task Block directly at the cursor** without breaking writing flow.
2. **True Two-Way Database Sync (No Orphaned Checkboxes):**
   - An inline task in the notepad is **not** plain markdown `- [ ]` text trapped inside a document. The editor stores an atomic `TaskNodeView` pointer (`taskId: "TSK-104"`), immediately creating or binding to a real row in Postgres `tasks`.
   - **Live Bi-Directional Updates:** Checking a task off, editing its title, setting `Due: Today`, tagging it to a Project (`Q1 Checkout Launch`), or reassigning it to `@coder` inside your notepad **instantly updates Postgres, the Asana Project Board, and your Synced Task List** (broadcast via Centrifugo). Likewise, completing or updating a task on a Project Board immediately updates its inline block inside your notepad.
3. **Unified Personal Task Rail (Beside the Notepad):**
   - Displays every task assigned to that person for **Today**, **From Projects**, **Meeting Action Items**, and **Personal / Uncategorized**—including tasks just created inline inside the notepad.
   - One-click **"Pull into notepad"** embeds any existing project task right at your cursor in today's notepad so you can take freeform notes right underneath it while working.
   - Unfinished tasks from yesterday optionally carry forward into Today's queue with one click while keeping yesterday's historical daily note preserved in Brain (`people/<handle>/notes/YYYY-MM-DD.md`).

---

## 15. Architectural Laws & Compatibility with Upstream Berd

Per `LAWS/README.md`:
- **Preserved Laws (`LAWS/CHAT.md`):** All composer queue ordering, single-turn dispatch, steering, and subagent attribution invariants remain strictly intact for both 1:1 chats and multi-user channel agent invocations.
- **Proposed New Laws (to ratify before implementation):**
  1. **Zero-Context Secret Law:** The system **MUST NOT** inject raw credential values into any LLM context, transcript, or Brain Markdown file, and **MUST** scrub accidental secret echoes from tool outputs.
  2. **Invisible Git Law:** Non-engineering users **MUST NOT** be required to run git commands or resolve git merge conflicts to read or write Company Brain knowledge.
  3. **Permission Intersection Law:** An agent invocation **MUST NOT** exercise a tool, Brain path, or credential that is disallowed by either the agent's role policy or the triggering user's RBAC role.
  4. **Universal Mention Law:** Typing `@` in any collaborative text surface (chat, channel, DM, canvas note, design comment, artifact comment, daily notepad) **MUST** offer the unified directory of agents, teammates, Brain docs, and artifacts.
  5. **Single-Source Task Sync Law:** Any inline task created inside a user's freeform notepad **MUST** persist immediately as a first-class database task record and stay two-way synchronized across the user's daily task list and linked project boards.

---

## 16. Phased Implementation Roadmap

| Phase | Scope & Deliverables | Exit Criteria |
|---|---|---|
| **Phase 0: Foundation & Clean Fork** | Strip Block-internal `kgoose` dependencies (`automations.rs`, `connections/catalog.ts`); add license CI gate (`cargo-deny` + `pnpm licenses` enforcing MIT/Apache-2.0/BSD); stand up `berd-hq-server` (Postgres + OIDC Auth + S3 + Centrifugo + Hocuspocus); adopt Bolster Design System tokens. | Multi-user login works in Tauri desktop + Web build; zero `kgoose` runtime calls; CI green. |
| **Phase 1: Company Brain, Vault & Multi-Model Gateway** | Build `BrainSvc` (Gitoxide + Tantivy + LanceDB + S3 `brain-blob://`) + universal `brain` MCP server; deploy Rust Zero-Context Credential Proxy + AWS STS broker; integrate Portkey/Bifrost multi-subscription gateway (Claude, Gemini, OpenAI, ElevenLabs, Seedance); ship 8 pre-programmed company agents + `agent_call`. | Any agent on Goose/Claude/Codex/OpenCode can remember/search Brain, upload S3 blobs, call AWS STS without seeing secrets, and invoke peer agents. |
| **Phase 2: 2D Doll Canvas, Channels, Projects/Notepad & Routines** | Upgrade Berd 2D Home Canvas with Yjs presence (live 2D employee dolls + 8 agent dolls); ship Slack-like Channels/DMs + universal `@` mentions; build Asana-style Projects/Tasks DB + per-person My Day Freeform Notepad (`Tiptap` MIT two-way task blocks); replace automations backend with Hatchet (MIT); wire Vexa (Zoom/Meet) + Activepieces MIT connectors into Brain & task ingestion. | Whole team sees each other's 2D dolls on Canvas, chats in channels with `@agent`, manages projects & daily freeform notepads with live DB-synced tasks, receives auto-ingested Zoom/Meet notes/tasks, and runs scheduled routines. |
| **Phase 3: Multi-Repo, Artifact Store & Built-in Browser** | Org Repo Registry + multi-repo worktree orchestration; Ad-hoc Artifact/Dashboard Repo generator + Postgres Artifact Store with comments; embedded Chromium/CDP Browser pane with Playwright MCP + Stagehand for live app QA. | Team spins up live dashboards in one prompt, collaborates on artifacts, and watches `@coder`/`@security` test real product repos in the built-in browser. |
| **Phase 4: Brand Hub & Dual-Mode Design Canvas** | Build Brand & Design System Hub (`brand/tokens.json` + Style Dictionary + S3 assets); ship Product Design Mode (Onlook-based live React/Tailwind frames + "Send to `@coder`") and Marketing Ad Studio (Konva multi-size ad batches + Seedance video + ElevenLabs audio). | Designers prototype & approve live UI before coding; Marketing produces on-brand multi-format static & video ad suites end-to-end inside Berd HQ. |


---

## First-Class App-Wide Feature & Bug Request System

Bolster HQ treats every **bug report** and **feature request** as a first-class, app-wide object with its own dedicated discussion channel, AI triage and code investigation, video comprehension, pre-submission clarity coaching, and direct one-click promotion into a build session.

### 1. Surfaces & Navigation
- **Sidebar — `All requests & builds`**: A company-wide Release 1010 table listing every **Bug**, **Feature**, and **Build** (including all deploys) across **all products**, showing Type (`Bug` / `Feature` / `Build`), Title, Product, Severity, **Understanding %**, **Fix confidence %**, **QC / Status**, and timestamp. Supports search, product/type/severity filtering, and opens any row's full spec, QC checklist, screenshots, and channel record.
- **Product → Build**: Shows the scoped **Bugs & feature requests** list for **that product only**, directly beneath **Sessions**, with severity pills and one-click **Open** / **Start session**.
- **Product → Overview**: Shows aggregate quality & velocity stats (**Bugs received**, **Bugs fixed**, **Median time to fix**, **Open requests**) alongside product usage metrics.
- **Global submission modal (`+ Report bug / feature`)**: Accessible from the sidebar table, Product Overview, and Product Build.

### 2. Pre-Submission AI Bug Reader & Duplicate Detection (Submission Modal)
Most raw bug reports arrive underspecified or duplicate an already-open request. Before a report is submitted:
- **Live duplicate detection:** The **AI Bug Reader** checks the draft against existing open bugs and feature requests in real time. When a likely match is found, the modal footer promotes **`+1 & add my context`** as the primary CTA alongside a subtle `tertiary-borderless` **`Create new anyway`** secondary option. Choosing **`+1 & add my context`**:
  1. Appends the user's text notes, attached video(s), LogRocket session(s), and any customer notification emails to the existing request.
  2. Subscribes the user as a co-poster so they receive all channel and status notifications.
  3. Updates severity if warranted (e.g. escalating priority when multiple users/customers are hit).
  4. Increments the **`+1`** count (shown directly on every row in **All requests & builds**) and posts an automatic `+1` update note into the request's channel so everyone in that chat is notified.
- **Clarity coaching:** Evaluates the draft title, description, selected product, and attached screenshots, screen-recording videos, or **LogRocket session links** in real time.
- **Automatic LogRocket matching:** Searches the company's connected **LogRocket** account (by reporter/customer email, affected route/URL, and recent time window) and offers matching sessions right in the modal to attach with one click.
- Computes a live clarity score and immediately prompts the poster **before submission** for any missing context (e.g., exact steps to reproduce, what happened vs. what was expected, affected screen/URL, or a short screen-recording video / LogRocket session) so nonsensical or unactionable bugs are caught at the door.

### 3. Dedicated Discussion Channel & Customer Milestone Notifications
- Every bug or feature request owns its own **real Bolster HQ channel** embedded in a card box underneath the request details — reusing the exact same channel message stream and composer component as every other channel (mentions, file/video drops, reactions, threads).
- **Auto-notify original poster:** The original poster is automatically subscribed and notified on every new message in the channel (teammate replies, AI clarification questions, QC updates, and shipped notifications) without needing an explicit `@mention`.
- **Customer / email subscribers:** One or many customers (by name or email) can be added to any request (either at submission or on the request detail page). Subscribed customers automatically receive clean status updates at three milestones:
  1. **Build started**
  2. **In testing (QC)**
  3. **Deployed / live**
  Internal channel messages, code details, and AI triage scores remain private to the Bolster team.
- Whenever the AI triage agent's **Understanding %** is below the actionable threshold (or key context is missing), it **automatically posts targeted clarifying questions** in the thread and notifies/requests the poster to reply or attach a screen recording / LogRocket replay.

### 4. AI Triage, Video & LogRocket Inspection, Code Investigation & Structured Spec
On submission (and automatically re-run whenever the poster replies or uploads a new video/session):
1. **Video & LogRocket comprehension**: The agent watches any attached screen recordings/videos **and** automatically searches connected **LogRocket** sessions for matching replays (by user email, route, and timestamp), extracting timestamped observations of user clicks, visual glitches, console errors, and failed network requests.
2. **Restated problem**: Generates a clear, structured rephrasing of the raw report so engineering and product share an unambiguous problem statement.
3. **Understanding %**: Assigns a transparent `0–100%` score reflecting how completely the agent understands the problem (and explicitly lists any remaining unknowns).
4. **User flow (Current vs. Expected)**:
   - **User flow**: How a user interacts with the affected feature.
   - **Currently happening (wrong)**: Exact broken or missing behavior today.
   - **Expected behavior (fixed)**: Exact user flow once resolved.
5. **Acceptance criteria**: Concrete, verifiable checklist items that define "done".
6. **Code lookup & proposed fix + Fix confidence % + Blast radius safety %**: Inspects the product's connected GitHub repository, identifies the relevant files/symbols, proposes a concrete fix or implementation plan, assigns a `0–100%` **Fix confidence %**, and assigns a `0–100%` **Blast radius safety %** (lower = wide blast radius / higher risk; higher = localized / low risk).
   - **Combined score routing** (`avg(Understanding %, Fix confidence %, Blast radius safety %)`):
     - **> 90% combined (blue):** Recommends **Auto-fix & deploy** (one-click autonomous fix, test, UX check, and deploy).
     - **60% – 90% combined:** Recommends a **Human-supervised session** (opens in Build with full triage context pre-loaded — catches high-blast-radius changes even when understanding is high).
     - **< 60% combined:** Requests **greater detail** from the poster and surfaces a direct **Add context / video / LogRocket session** action.
7. **Mandatory test requirement**: Every bug fix or new feature **must** include **at least one new automated test** covering the reported failure mode or new user flow (proposed upfront in the triage spec and enforced before merge).
8. **Three-step lifecycle (`Build → QC → Deploy`) & Blast-Radius QC Test Flow**:
   Every bug or feature moves through three explicit steps:
   - **Step 1 — Build:** Implements the fix/feature on a branch and adds at least one new automated test.
   - **Pre-QC Gate (automatic before QC starts):**
     1. Re-computes the **blast radius** from the actual git diff of the branch/commit.
     2. Runs **all automated checks & tests** (lint, typecheck, existing suite + newly added test(s)) and **automatically fixes any failures** until the full suite is green.
   - **Step 2 — QC (activates only after Build + automated tests pass):**
     1. **Unified QC Checklist (main view):** Combines **Corrected user flow**, **Acceptance criteria**, and **Diff-refreshed blast radius flows** into one single checklist.
     2. **Live per-item states:**
        - **Succeeded:** Marked done with a de-emphasized checkmark and expandable **Screenshots** strip so anyone can inspect the permanent visual record of each step.
        - **Corrected:** When a check fails during QC, the agent automatically diagnoses, fixes, re-runs tests, and re-verifies it, marking the item **Corrected** with before/after screenshots.
        - **Running (`Observe live`):** Shows which check the QC agent is actively executing right now; clicking **Observe live** takes you straight into the **full-size Build session** (left: the **exact same session chat** with full prior build context and history; right: the full-height **Preview** pane at that branch/commit with `Preview · QC · Design · Changes · Terminal` tabs) so you can watch and steer the agent live in context.
        - **Queued:** Items waiting for the QC agent to reach them show **Queued**.
     3. **Persisted step screenshots:** Automatically captures and stores a timestamped screenshot of **every user-flow step** executed during QC (saved in HQ's blob store and linked to the request & PR) so anyone can audit or verify QC evidence later.
   - **Step 3 — Deploy:** Once QC passes, merges and ships OTA.

### 5. Unified Deploy Modal & Permanent Session / Deployment Record
Every deploy — whether it started as a **bug report**, a **feature request**, or an ad-hoc **chat session** — flows through the exact same QC pipeline and lands in the exact same permanent record:
- **QC inside the Deploy modal (`SendDialog`):** Opening **Deploy** automatically generates the diff-based **QC checklist** (automated tests + user flow + acceptance criteria + blast radius) and shows live progress (`Succeeded`, `Corrected`, `Running` with `Observe live`, `Queued`) right inside the Deploy modal alongside Title, Summary, and **When to launch** (`Launch now` / `Auto-launch` / `Review first`).
- **Unified Sessions & Deployments list (Product → Build):** Lists every **open chat**, active build, QC run, and shipped deployment for that product in one list with its **QC status** (`QC 5/5 ✓`, `QC 2/5 running`, `1 auto-corrected`), diff size, PR/merge commit, and **Continue** / **Record** actions.
- **Permanent audit & chat record in arrears:** Every session preserves its **full chat transcript/context** permanently alongside the original bug/feature request, AI triage & user flows, QC checklist with saved step-by-step screenshots, code diff, PR/merge commit, and customer notifications sent — so opening any past deployment or continuing a session always has the full history.

### 6. Long-Running Contextual Chats & Inline Deploy Checkpoints
When building normally (not from a single bug/feature request), chats are **long-running and feature-scoped** (e.g., a `Scheduling` chat where you work through the scheduling feature, modal, and follow-up refinements over days):
- **Automatic slice-per-deploy:** Each time you click **Deploy**, Bolster HQ captures everything since the previous deploy (that slice of chat messages, any Design Canvas updates, generated spec/acceptance criteria, git diff, and its own auto-generated **QC checklist + saved step screenshots**) as a standalone **Build** record (appearing in both **Product → Build → Sessions** and **All requests & builds**).
- **Inline Build Record card in chat:** Right inside the chat timeline, Bolster HQ inserts a compact **Deploy Checkpoint card** linking to that Build's detail page (chat slice, design, spec, QC screenshots, PR/merge) — visually dividing the conversation into clean chapters.
- **Seamless continuation (no forced reset):** The chat never locks after a deploy — you simply keep typing for the very next change, and Bolster HQ automatically starts the next branch/slice from latest `main` while keeping all prior conversation context intact.
