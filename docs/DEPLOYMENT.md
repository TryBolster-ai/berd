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
- Requires Bearer session authentication (`POST /api/v1/auth/login`) for all protected API routes.
- Enforces server-side RBAC on private channels, restricted agents, Federated Git Brain repos, and `brain-blob://` downloads.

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
