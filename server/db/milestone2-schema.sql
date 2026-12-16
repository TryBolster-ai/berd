-- Milestone 2: S3 Blob Storage, Zero-Context Encrypted Vault, Cron Routine Runs,
-- Multi-Model AI Usage Telemetry, and First-Class Ingestion Events
-- Compatible with SQLite 3 and PostgreSQL 15+.

CREATE TABLE IF NOT EXISTS blob_objects (
  id TEXT PRIMARY KEY,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL,
  storage_backend TEXT NOT NULL DEFAULT 'local',
  storage_key TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'artifact',
  retention_policy TEXT NOT NULL DEFAULT 'never',
  expires_at TEXT,
  brain_repo_id TEXT,
  channel_id TEXT,
  uploaded_by TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_blob_objects_category
  ON blob_objects (category, created_at);

CREATE TABLE IF NOT EXISTS vault_secrets (
  handle TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'custom',
  scope TEXT NOT NULL DEFAULT 'workspace',
  inject_mode TEXT NOT NULL DEFAULT 'bearer',
  header_name TEXT NOT NULL DEFAULT 'Authorization',
  allowed_domains_json TEXT NOT NULL DEFAULT '[]',
  iv_b64 TEXT NOT NULL,
  auth_tag_b64 TEXT NOT NULL,
  ciphertext_b64 TEXT NOT NULL,
  rotated_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vault_audit_log (
  id TEXT PRIMARY KEY,
  handle TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_url TEXT NOT NULL DEFAULT '',
  status_code INTEGER,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vault_audit_created
  ON vault_audit_log (created_at);

CREATE TABLE IF NOT EXISTS routine_runs (
  id TEXT PRIMARY KEY,
  routine_id TEXT NOT NULL,
  routine_name TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  trigger_source TEXT NOT NULL DEFAULT 'manual',
  status TEXT NOT NULL DEFAULT 'ok',
  summary TEXT NOT NULL DEFAULT '',
  brain_commit TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  finished_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_routine_runs_started
  ON routine_runs (started_at);

CREATE TABLE IF NOT EXISTS ai_usage_log (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  agent_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_created
  ON ai_usage_log (created_at);

CREATE TABLE IF NOT EXISTS ingestion_events (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  provider TEXT NOT NULL,
  title TEXT NOT NULL,
  blob_id TEXT,
  brain_repo_id TEXT,
  brain_path TEXT,
  channel_id TEXT,
  tasks_created INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ingested',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ingestion_events_created
  ON ingestion_events (created_at);
