-- Changes already applied. A browser repeats a change when it did not hear back,
-- and an old repeat must not undo what someone has done since.
CREATE TABLE IF NOT EXISTS workspace_changes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

-- What the company changed about its sidebar, and the apps added to it. What HQ
-- and mods show by themselves is not stored until someone moves or renames it.
CREATE TABLE IF NOT EXISTS sidebar_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  url TEXT,
  app_id TEXT,
  position DOUBLE PRECISION NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0
);
