-- Changes already applied. A browser repeats a change when it did not hear back,
-- and an old repeat must not undo what someone has done since.
CREATE TABLE IF NOT EXISTS workspace_changes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  applied_at TEXT NOT NULL
);
