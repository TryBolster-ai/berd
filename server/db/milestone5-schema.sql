-- Milestone 5/6: Google Workspace SSO Identities & oi-kit StateMachine / Workflow Persistence
-- Compatible with both PostgreSQL 16 and SQLite 3 WAL.

CREATE TABLE IF NOT EXISTS sso_identities (
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  hosted_domain TEXT,
  picture_url TEXT,
  last_login_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (provider, subject)
);

CREATE TABLE IF NOT EXISTS oi_kit_sessions (
  id TEXT PRIMARY KEY,
  parent_session_id TEXT,
  root_agent_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  channel_id TEXT,
  goal TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  max_turns INTEGER NOT NULL DEFAULT 6,
  turns_used INTEGER NOT NULL DEFAULT 0,
  require_approvals INTEGER NOT NULL DEFAULT 1,
  state_json TEXT NOT NULL,
  summary TEXT,
  error_text TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS oi_kit_approvals (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  tool_call_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  arguments_json TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  decided_by TEXT,
  decision_note TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT
);
