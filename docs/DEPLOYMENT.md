# Deploying Bolster HQ

Bolster HQ ships from a single codebase to four targets:

1. **Multi-User Cloud Web Portal + Control Plane API** (Docker Compose: PostgreSQL 16 + S3/MinIO + Node 24)
2. **macOS Desktop App** (Tauri 2 `.app` / `.dmg` with local Goose/ACP + Federated Git Brain)
3. **iOS Native App** (Capacitor 9 Xcode project)
4. **Android Native App** (Capacitor 9 Gradle project)

---

## 1. Multi-User Cloud Production Stack (Docker Compose)

```bash
cp .env.example .env
# Generate a persistent 256-bit AES-GCM master key for the Zero-Context Vault:
echo "BOLSTER_VAULT_MASTER_KEY=$(openssl rand -hex 32)" >> .env

# Build and start PostgreSQL 16 + MinIO S3 + Bolster HQ (Web SPA + API on :4152):
docker compose up -d --build
```

- **App & API URL:** `http://localhost:4152` (put Caddy, Nginx, or Cloudflare Tunnel in front for HTTPS)
- **Healthcheck:** `GET /api/v1/health`
- **External Postgres / AWS S3 / Cloudflare R2:** Set `DATABASE_URL`, `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY` in `.env` (or manage S3 + LLM API keys encrypted inside **Settings → Vault & credentials**).

In production (`NODE_ENV=production`), `server/hq-server.mjs`:
- Serves the built React 19 SPA from `dist/` on the same origin as `/api/v1/*` (zero CORS overhead).
- Requires Bearer session authentication (`POST /api/v1/auth/login` or Google Workspace SSO `/api/v1/auth/google/start`) for all protected API routes.
- Enforces server-side RBAC on private channels, restricted agents, Federated Git Brain repos, `oi-kit` sub-agent workflows, and `brain-blob://` downloads.

---

## 1b. Setting up Google Workspace SSO (`@bolsterbuilt.com`)

1. Open [Google Cloud Console → APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials).
2. Configure the **OAuth consent screen** as **Internal** (restricts login to your `bolsterbuilt.com` Google Workspace org automatically) or External with domain restriction enforced by Bolster HQ.
3. Click **Create Credentials → OAuth client ID → Web application**.
4. Add your Authorized Redirect URI(s):
   - Production: `https://hq.bolsterbuilt.com/api/v1/auth/google/callback`
   - Local testing: `http://127.0.0.1:4152/api/v1/auth/google/callback`
5. Put the Client ID and Client Secret in `.env` (or paste them inside **Settings → Members & roles → Google Workspace SSO**, which encrypts the secret inside the AES-256-GCM Vault):
   ```bash
   PUBLIC_BASE_URL=https://hq.bolsterbuilt.com
   GOOGLE_OAUTH_CLIENT_ID=your-client-id.apps.googleusercontent.com
   GOOGLE_OAUTH_CLIENT_SECRET=GOCSPX-your-secret
   GOOGLE_SSO_ALLOWED_DOMAINS=bolsterbuilt.com
   ```
6. Anyone with an `@bolsterbuilt.com` Google account can click **Continue with Google (@bolsterbuilt.com)** — their account is automatically matched or provisioned on first login, while non-`@bolsterbuilt.com` emails are rejected with `403`.

---

## 1c. Fastest Ways to Deploy & Test with Your Team

- **Option A — Instant Staging Test from Your Mac (2 min, free):**
  Run `docker compose up -d --build` (or `pnpm build && NODE_ENV=production pnpm hq:server`), then expose `:4152` over HTTPS with Cloudflare Tunnel (`cloudflared tunnel --url http://localhost:4152`) and paste that `https://...trycloudflare.com/api/v1/auth/google/callback` URL into Google OAuth Redirect URIs.
- **Option B — One-Click Cloud Deploy (Railway / Render / Fly.io):**
  Deploy directly from this repo's root [Dockerfile](../Dockerfile), attach a managed PostgreSQL database (`DATABASE_URL`), attach a persistent volume mounted at `/data`, set `BOLSTER_VAULT_MASTER_KEY`, `PUBLIC_BASE_URL`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, and `GOOGLE_SSO_ALLOWED_DOMAINS=bolsterbuilt.com`, and point `hq.bolsterbuilt.com` DNS to it.
- **Option C — Dedicated VPS (AWS EC2 / DigitalOcean / Hetzner + Caddy):**
  Run `docker compose up -d --build` behind Caddy (`hq.bolsterbuilt.com { reverse_proxy localhost:4152 }`) for automatic Let's Encrypt TLS.

---

## 2. Local Development (Zero-Config SQLite WAL + Live Vite HMR)

```bash
source ./bin/activate-hermit
pnpm hq:server   # Starts Control Plane on http://127.0.0.1:4152 (SQLite WAL in .bolster-hq-data/)
pnpm dev         # Starts Vite Web UI on http://localhost:1520/
```

---

## 3. macOS Desktop App (Tauri 2)

```bash
source ./bin/activate-hermit
just setup       # Installs deps, builds SDK, builds pinned Goose backend
just bundle      # Stages Goose sidecar and creates macOS .app / .dmg
```

---

## 4. iOS & Android Mobile Apps (Capacitor 9)

```bash
source ./bin/activate-hermit
pnpm build       # Builds dist/
pnpm cap:sync    # Syncs dist/ into ios/ and android/

# Open in Xcode (iOS) or Android Studio (Android):
pnpm cap:ios
pnpm cap:android
```

Inside the mobile app, open **Settings → General** and set your **Control Plane URL** to your deployed HTTPS Bolster HQ server (e.g., `https://hq.yourcompany.com`). IndexedDB caching + offline FIFO outbox queueing keep the app instant and usable even when offline.
