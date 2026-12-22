-- Milestone 6 (Buzz 1.0 Agent Plugin Architecture):
-- Tag-based session lookup + persistent plugin sessions with mid-turn steering queue.
-- Compatible with both PostgreSQL 16 and SQLite 3 WAL.

CREATE TABLE IF NOT EXISTS agent_plugin_sessions (
  id TEXT PRIMARY KEY,
  plugin_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  thread_key TEXT,
  status TEXT NOT NULL DEFAULT 'idle',
  system_prompt_override TEXT,
  steering_queue_json TEXT NOT NULL DEFAULT '[]',
  history_json TEXT NOT NULL DEFAULT '[]',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_session_tags (
  session_id TEXT NOT NULL,
  tag_key TEXT NOT NULL,
  tag_value TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (session_id, tag_key)
);

CREATE INDEX IF NOT EXISTS idx_agent_session_tags_lookup
  ON agent_session_tags (tag_key, tag_value);
