-- Workflows, the lists they work on, and the connections they use.
-- Compatible with both PostgreSQL 16 and SQLite 3 WAL.

CREATE TABLE IF NOT EXISTS wf_connections (
  id TEXT PRIMARY KEY,
  connector_id TEXT NOT NULL,
  name TEXT NOT NULL,
  config_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wf_lists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  fields_json TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wf_list_items (
  id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL,
  values_json TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wf_list_items_list ON wf_list_items(list_id, created_at);

CREATE TABLE IF NOT EXISTS wf_workflows (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  definition_json TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wf_runs (
  id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL,
  status TEXT NOT NULL,
  depth INTEGER NOT NULL DEFAULT 0,
  trigger_json TEXT NOT NULL,
  steps_json TEXT NOT NULL DEFAULT '{}',
  error TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_wf_runs_workflow ON wf_runs(workflow_id, started_at);

-- One row per event already handled, so a webhook sent twice, or two servers
-- running during a deploy, start a workflow only once.
CREATE TABLE IF NOT EXISTS wf_claims (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);
