-- Changes already applied. A browser repeats a change when it did not hear back,
-- and an old repeat must not undo what someone has done since.
CREATE TABLE IF NOT EXISTS workspace_changes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

-- What the company changed about its sidebar, and the apps added to it. What HQ
-- and mods show by themselves is not stored until someone moves or renames it, and
-- then without a position until it is moved.
CREATE TABLE IF NOT EXISTS sidebar_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  url TEXT,
  app_id TEXT,
  position DOUBLE PRECISION,
  hidden INTEGER NOT NULL DEFAULT 0,
  is_private INTEGER NOT NULL DEFAULT 0,
  owner_id TEXT,
  auth_scope TEXT,
  member_ids_json TEXT
);

-- The ids of people who were removed, so that nobody new gets one of them.
CREATE TABLE IF NOT EXISTS removed_people (
  id TEXT PRIMARY KEY
);
