-- Unified HQ UX: Org-Chart Governance, Tiered Approvals, Scoped Grants,
-- Unified Needs You Escalations, Public Page Shares & Brain Sync Sources.
-- Compatible with SQLite 3 WAL and PostgreSQL 16.

CREATE TABLE IF NOT EXISTS approval_policy (
  tier TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS approval_scoped_grants (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  granted_by TEXT NOT NULL,
  runs INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_scoped_grants_active
  ON approval_scoped_grants(scope, tool_name);

CREATE TABLE IF NOT EXISTS needs_you_items (
  id TEXT PRIMARY KEY,
  origin_agent_id TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'external',
  kind TEXT NOT NULL DEFAULT 'Approval gate',
  scope TEXT NOT NULL DEFAULT '#general',
  tool_name TEXT NOT NULL DEFAULT 'hq.action',
  app_name TEXT NOT NULL DEFAULT 'HQ',
  title TEXT NOT NULL,
  meta TEXT NOT NULL DEFAULT '',
  financial INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  decided_by TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_needs_you_status
  ON needs_you_items(status, created_at);

CREATE TABLE IF NOT EXISTS public_page_shares (
  token TEXT PRIMARY KEY,
  file_id TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1,
  require_email INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS brain_sync_apps (
  app_id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS brain_website_sources (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  cadence TEXT NOT NULL DEFAULT '6h',
  page_count INTEGER NOT NULL DEFAULT 0,
  last_synced_at TEXT
);
