-- Mods: changes to HQ's own interface, written by talking to an agent.
-- Runs on SQLite and Postgres.

CREATE TABLE IF NOT EXISTS hq_mods (
  id TEXT PRIMARY KEY,
  -- What everyone runs. Empty until the first publish.
  live_version_id TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Every published version is kept, so a publish can be undone.
CREATE TABLE IF NOT EXISTS hq_mod_versions (
  id TEXT PRIMARY KEY,
  mod_id TEXT NOT NULL,
  -- The version this one replaced. Undoing goes back along these.
  previous_id TEXT,
  manifest_json TEXT NOT NULL,
  published_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- One person's unpublished work on a mod, and their chat with the agent about it.
CREATE TABLE IF NOT EXISTS hq_mod_drafts (
  mod_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  -- Empty while there is only a chat.
  manifest_json TEXT,
  -- The live version it started from, to notice a colleague's publish meanwhile.
  base_version_id TEXT,
  chat_json TEXT NOT NULL DEFAULT '[]',
  writing INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (mod_id, owner_id)
);

-- What a mod remembers, shared by everyone who uses it.
CREATE TABLE IF NOT EXISTS hq_mod_storage (
  mod_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (mod_id, key)
);

-- Structured database tables for mods (mini-apps, dashboards, cron snapshots).
-- Each mod (or draft) owns isolated named tables with queryable JSON rows.
CREATE TABLE IF NOT EXISTS hq_mod_rows (
  mod_id TEXT NOT NULL,
  table_name TEXT NOT NULL,
  row_id TEXT NOT NULL,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (mod_id, table_name, row_id)
);
CREATE INDEX IF NOT EXISTS hq_mod_rows_by_table
  ON hq_mod_rows (mod_id, table_name, updated_at);

-- When a mod's server code ran and how that went. mod_id is a mod, or a person's
-- draft of it. The last 50 that pages asked for are kept, and the last 50 that ran by
-- themselves.
CREATE TABLE IF NOT EXISTS hq_mod_runs (
  id TEXT PRIMARY KEY,
  mod_id TEXT NOT NULL,
  trigger_kind TEXT NOT NULL,
  fn TEXT NOT NULL,
  error TEXT,
  log TEXT,
  started_at TEXT NOT NULL,
  ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS hq_mod_runs_by_mod ON hq_mod_runs (mod_id, started_at);
