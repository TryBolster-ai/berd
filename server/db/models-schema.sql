-- Which AI models HQ can use, and which one it should use.
-- Runs on SQLite and Postgres.

-- What each provider last said the connected key can use.
CREATE TABLE IF NOT EXISTS ai_model_lists (
  provider TEXT PRIMARY KEY,
  models_json TEXT NOT NULL DEFAULT '[]',
  -- The last time the list arrived. Empty until it first does.
  checked_at TEXT,
  -- Why the last attempt failed. The older list stays in use.
  error TEXT
);

-- Models people picked. No row means HQ picks.
CREATE TABLE IF NOT EXISTS ai_model_choices (
  -- "provider:openai" or "agent:<agent id>"
  scope TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  -- The whole model as it was when picked, to find a close match once it is gone.
  model_json TEXT NOT NULL,
  chosen_by TEXT NOT NULL,
  chosen_at TEXT NOT NULL
);
