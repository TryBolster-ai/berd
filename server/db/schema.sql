-- Bolster HQ Canonical Relational Schema
-- Compatible with SQLite 3 (local WAL mode via node:sqlite) and PostgreSQL 15+ (cloud control plane).

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS workspace_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  handle TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'Member',
  initials TEXT NOT NULL,
  skin TEXT NOT NULL DEFAULT '#f2c9a6',
  hair TEXT NOT NULL DEFAULT '#1c1a1b',
  hair_style TEXT NOT NULL DEFAULT 'short',
  shirt TEXT NOT NULL DEFAULT '#084bff',
  glasses INTEGER NOT NULL DEFAULT 0,
  activity TEXT NOT NULL DEFAULT 'Online in Bolster HQ',
  zone TEXT NOT NULL DEFAULT 'Engineering',
  channel_id TEXT,
  panel TEXT,
  panel_mode TEXT,
  pos_x REAL NOT NULL DEFAULT 120,
  pos_y REAL NOT NULL DEFAULT 120,
  online INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  handle TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  harness TEXT NOT NULL,
  is_private INTEGER NOT NULL DEFAULT 0,
  member_ids_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'idle',
  unread INTEGER NOT NULL DEFAULT 0,
  task TEXT NOT NULL DEFAULT 'Ready',
  pos_x REAL NOT NULL DEFAULT 220,
  pos_y REAL NOT NULL DEFAULT 120
);

CREATE TABLE IF NOT EXISTS canvas_widgets (
  id TEXT PRIMARY KEY,
  widget_type TEXT NOT NULL,
  pos_x REAL NOT NULL,
  pos_y REAL NOT NULL,
  title TEXT,
  body TEXT
);

CREATE TABLE IF NOT EXISTS channels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_private INTEGER NOT NULL DEFAULT 0,
  member_ids_json TEXT NOT NULL DEFAULT '[]',
  agent_ids_json TEXT NOT NULL DEFAULT '[]',
  unread INTEGER NOT NULL DEFAULT 0,
  linked_repos_json TEXT NOT NULL DEFAULT '[]',
  files_json TEXT NOT NULL DEFAULT '[]',
  memory_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  thread_key TEXT NOT NULL,
  author TEXT NOT NULL,
  badge TEXT NOT NULL DEFAULT 'Member',
  is_agent INTEGER NOT NULL DEFAULT 0,
  time_label TEXT NOT NULL,
  body TEXT NOT NULL,
  card_json TEXT,
  reactions_json TEXT NOT NULL DEFAULT '[]',
  replies_json TEXT NOT NULL DEFAULT '[]',
  pinned INTEGER NOT NULL DEFAULT 0,
  saved INTEGER NOT NULL DEFAULT 0,
  edited INTEGER NOT NULL DEFAULT 0,
  muted INTEGER NOT NULL DEFAULT 0,
  reminder TEXT,
  task_id TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'sent',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_thread_key ON messages(thread_key, sort_order);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  channel_id TEXT,
  assignee_id TEXT NOT NULL,
  due TEXT NOT NULL DEFAULT 'Today',
  status TEXT NOT NULL DEFAULT 'todo',
  source TEXT NOT NULL DEFAULT 'channel',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id);
CREATE INDEX IF NOT EXISTS idx_tasks_channel ON tasks(channel_id);

CREATE TABLE IF NOT EXISTS notepad_blocks (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  block_type TEXT NOT NULL,
  body TEXT,
  task_id TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_notepad_owner ON notepad_blocks(owner_id, sort_order);

CREATE TABLE IF NOT EXISTS brain_docs (
  path TEXT PRIMARY KEY,
  repo_id TEXT NOT NULL,
  title TEXT NOT NULL,
  folder TEXT NOT NULL,
  updated_label TEXT NOT NULL,
  acl TEXT NOT NULL,
  restricted INTEGER NOT NULL DEFAULT 0,
  blob_json TEXT,
  summary TEXT NOT NULL,
  decisions_json TEXT NOT NULL DEFAULT '[]',
  actions_json TEXT NOT NULL DEFAULT '[]',
  git_commit TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vcs_connections (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  org TEXT NOT NULL,
  label TEXT NOT NULL,
  auth TEXT NOT NULL,
  repos_count INTEGER NOT NULL DEFAULT 0,
  is_brain_host INTEGER NOT NULL DEFAULT 0,
  connected INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS repositories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  vcs_id TEXT NOT NULL,
  role TEXT NOT NULL,
  branch TEXT NOT NULL DEFAULT 'main',
  access TEXT NOT NULL,
  agents TEXT NOT NULL DEFAULT '',
  is_brain INTEGER NOT NULL DEFAULT 0,
  is_private INTEGER NOT NULL DEFAULT 0,
  s3_prefix TEXT,
  member_ids_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS integrations (
  id TEXT PRIMARY KEY,
  cls TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  connected INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS ai_subscriptions (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  plan TEXT NOT NULL,
  tier TEXT NOT NULL,
  monthly_spend REAL NOT NULL DEFAULT 0,
  monthly_cap REAL NOT NULL DEFAULT 500,
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS vault_handles (
  id TEXT PRIMARY KEY,
  handle TEXT NOT NULL,
  scope TEXT NOT NULL,
  allowed_agents TEXT NOT NULL,
  auth_type TEXT NOT NULL,
  last_used TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS routines (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cron TEXT NOT NULL,
  agent TEXT NOT NULL,
  target TEXT NOT NULL,
  status TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS dashboards (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  repo TEXT NOT NULL,
  owner TEXT NOT NULL,
  updated TEXT NOT NULL,
  template TEXT NOT NULL,
  widgets_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS ad_tests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  platform TEXT NOT NULL,
  status TEXT NOT NULL,
  cpa TEXT NOT NULL,
  roas TEXT NOT NULL,
  confidence TEXT NOT NULL,
  lift TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS optimizer_plays (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  impact TEXT NOT NULL,
  rationale TEXT NOT NULL,
  applied INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sync_audit (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  received_at TEXT NOT NULL
);
