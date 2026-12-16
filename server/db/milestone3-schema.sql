-- Milestone 3: Git-Backed Ad-Hoc Artifact/Dashboard Repos, Collaborative Comments,
-- Server-Side Live Browser QA Runs, and Persistent Dual-Mode Design Canvas Frames
-- Compatible with SQLite 3 and PostgreSQL 15+.

CREATE TABLE IF NOT EXISTS artifact_repos (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'dashboard',
  channel_id TEXT NOT NULL DEFAULT 'engineering',
  repo_dir TEXT NOT NULL,
  entry_file TEXT NOT NULL DEFAULT 'index.html',
  code_html TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT 'system',
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS artifact_comments (
  id TEXT PRIMARY KEY,
  artifact_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  body TEXT NOT NULL,
  x_pct REAL,
  y_pct REAL,
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_artifact_comments_artifact
  ON artifact_comments (artifact_id, created_at);

CREATE TABLE IF NOT EXISTS browser_qa_runs (
  id TEXT PRIMARY KEY,
  target_url TEXT NOT NULL,
  channel_id TEXT,
  agent_id TEXT NOT NULL DEFAULT 'security',
  status TEXT NOT NULL DEFAULT 'pass',
  http_status INTEGER,
  title TEXT NOT NULL DEFAULT '',
  console_errors_json TEXT NOT NULL DEFAULT '[]',
  checks_json TEXT NOT NULL DEFAULT '[]',
  screenshot_blob_id TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_browser_qa_runs_created
  ON browser_qa_runs (created_at);

CREATE TABLE IF NOT EXISTS design_frames (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL DEFAULT 'q1-checkout-launch',
  mode TEXT NOT NULL DEFAULT 'product',
  name TEXT NOT NULL,
  width INTEGER NOT NULL DEFAULT 390,
  height INTEGER NOT NULL DEFAULT 720,
  tokens_json TEXT NOT NULL DEFAULT '{}',
  code_html TEXT NOT NULL,
  approved INTEGER NOT NULL DEFAULT 0,
  approved_by TEXT,
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
