-- Files: pages, spreadsheets, documents, slides, PDFs and anything uploaded.
-- Runs on SQLite and Postgres.

CREATE TABLE IF NOT EXISTS hq_files (
  id TEXT PRIMARY KEY,
  -- What opens it. See server/files/kinds.mjs.
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  -- Without the dot. Empty for folders, pages and databases.
  ext TEXT NOT NULL DEFAULT '',
  mime TEXT NOT NULL DEFAULT '',
  icon TEXT,
  cover TEXT,
  -- Pages can hold pages, so any file can be a parent.
  parent_id TEXT,
  position DOUBLE PRECISION NOT NULL DEFAULT 0,
  owner_id TEXT NOT NULL,
  -- 'public', 'private', or empty for the same as the file it is in.
  access TEXT,
  -- What everyone may do with a public file.
  everyone_role TEXT NOT NULL DEFAULT 'editor',
  -- The columns and views of a database, or the values of one of its rows.
  props_json TEXT,
  -- The newest entry in its history.
  version_id TEXT,
  -- Goes up with every save, so a save over someone else's is noticed.
  rev INTEGER NOT NULL DEFAULT 0,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  -- The company brain document this page is, when it is one.
  brain_repo_id TEXT,
  brain_path TEXT,
  -- A mark of what that document said when it and the page were last the same.
  brain_seen TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  trashed_by TEXT,
  trashed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_hq_files_parent ON hq_files(parent_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_hq_files_brain ON hq_files(brain_repo_id, brain_path);

-- People given a role on one file, besides what it gives everyone.
CREATE TABLE IF NOT EXISTS hq_file_members (
  file_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  PRIMARY KEY (file_id, user_id)
);

-- One entry covers a stretch of editing, not a single save.
CREATE TABLE IF NOT EXISTS hq_file_versions (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  -- 'create', 'edit', 'upload', 'agent', 'template' or 'restore'.
  kind TEXT NOT NULL,
  -- Given by a person, to find it again.
  name TEXT,
  authors_json TEXT NOT NULL,
  -- A page keeps its content here, everything else in the blob store.
  doc_json TEXT,
  -- Who wrote which letters of a page. See server/files/blame.mjs.
  blame_json TEXT,
  blob_id TEXT,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  restored_from TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hq_file_versions ON hq_file_versions(file_id, seq);
CREATE INDEX IF NOT EXISTS idx_hq_file_versions_blob ON hq_file_versions(blob_id);

-- The small picture of what is in a file, by the content it was drawn from, so that it
-- never shows another version. Both are in the blob store. See server/files/previews.
CREATE TABLE IF NOT EXISTS hq_file_previews (
  blob_id TEXT PRIMARY KEY,
  picture_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hq_file_previews ON hq_file_previews(picture_id);

-- What happened to a file besides edits: renamed, moved, shared, trashed.
CREATE TABLE IF NOT EXISTS hq_file_events (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hq_file_events ON hq_file_events(file_id, created_at);

-- What a database was like before each step, so that all of it can go back to an earlier
-- moment. One row for each file that the step changed, which are rows of the database, and
-- always one for the database itself. See server/files/database/past.mjs.
CREATE TABLE IF NOT EXISTS hq_database_past (
  database_id TEXT NOT NULL,
  -- Counts what people did to this database, one after the other.
  step INTEGER NOT NULL,
  file_id TEXT NOT NULL,
  -- Only what the step replaced.
  was_json TEXT NOT NULL,
  PRIMARY KEY (database_id, step, file_id)
);
CREATE INDEX IF NOT EXISTS idx_hq_database_past_file ON hq_database_past(file_id);

-- A person's own marks on a file.
CREATE TABLE IF NOT EXISTS hq_file_marks (
  file_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  starred_at TEXT,
  opened_at TEXT,
  PRIMARY KEY (file_id, user_id)
);

CREATE TABLE IF NOT EXISTS hq_file_comments (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL,
  -- The first comment of the thread. Its own id when it is the first.
  thread_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  -- Where in the file, in the words of the editor that made it.
  anchor_json TEXT,
  created_at TEXT NOT NULL,
  edited_at TEXT,
  resolved_by TEXT,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_hq_file_comments ON hq_file_comments(file_id, created_at);

-- The words in a file, for search and for agents.
CREATE TABLE IF NOT EXISTS hq_file_text (
  file_id TEXT PRIMARY KEY,
  body TEXT NOT NULL
);

-- A page as people edit it together: everything up to `seq` in one piece, and the
-- changes since then. Both are Yjs updates in base64.
CREATE TABLE IF NOT EXISTS hq_page_docs (
  file_id TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  seq INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS hq_page_updates (
  file_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  data TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (file_id, seq)
);

-- Which person was behind each Yjs client, so that every letter has an author.
CREATE TABLE IF NOT EXISTS hq_page_clients (
  file_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (file_id, client_id)
);

-- Company brain pages with words that git does not have yet, up to change `seq`.
CREATE TABLE IF NOT EXISTS hq_brain_waiting (
  file_id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL
);

-- An office file people have open together: what they changed since it was opened, in
-- one order for everyone. See server/files/live.mjs. Empty again when all have left.
CREATE TABLE IF NOT EXISTS hq_live_sessions (
  file_id TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  -- The file in the form the editors start from.
  base_blob TEXT,
  -- Entries up to here are in the newest version of the file.
  saved_seq INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hq_live_log (
  file_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL,
  client_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  client_n INTEGER,
  body_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (file_id, seq)
);
CREATE TABLE IF NOT EXISTS hq_live_media (
  file_id TEXT NOT NULL,
  name TEXT NOT NULL,
  blob_id TEXT NOT NULL,
  PRIMARY KEY (file_id, name)
);

-- What pages point to: files, for "Linked from", and people, so that each mention is
-- told once. One row for each block it is in.
CREATE TABLE IF NOT EXISTS hq_page_links (
  file_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  block_id TEXT NOT NULL,
  PRIMARY KEY (file_id, kind, target_id, block_id)
);
CREATE INDEX IF NOT EXISTS idx_hq_page_links ON hq_page_links(target_id);

-- What someone should know about: a mention, an answer, a file shared with them,
-- or a request to open one of theirs.
CREATE TABLE IF NOT EXISTS hq_file_notices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  file_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  from_id TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_hq_file_notices ON hq_file_notices(user_id, created_at);

-- One person's chat with the agent about a file.
CREATE TABLE IF NOT EXISTS hq_file_chats (
  file_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  messages_json TEXT NOT NULL,
  working INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (file_id, user_id)
);
