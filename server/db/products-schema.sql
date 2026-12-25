-- Product managers: one agent per product, with its spec, its bugs, its work, its
-- design and how the product is used. Lists that people edit side by side are rows of
-- their own, so that two of them never undo each other. JSON is kept as text.

CREATE TABLE IF NOT EXISTS pm_products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- What its product manager is called, without the @.
  handle TEXT NOT NULL UNIQUE,
  covers TEXT NOT NULL,
  -- Words that send a bug to this product.
  words_json TEXT NOT NULL,
  position DOUBLE PRECISION NOT NULL,
  -- off (no product manager), setup or on
  stage TEXT NOT NULL,
  paused INTEGER NOT NULL,
  responsible_id TEXT,
  settings_json TEXT NOT NULL,
  spec_json TEXT NOT NULL,
  competitors_json TEXT NOT NULL,
  -- How far the setup is: what the change that adds counting is, and the baseline.
  setup_json TEXT NOT NULL,
  setup_by TEXT,
  setup_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pm_repos (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  repo TEXT NOT NULL,
  -- change or read
  access TEXT NOT NULL,
  -- Where its pull requests go, and the branch customers have.
  base_branch TEXT NOT NULL,
  live_branch TEXT NOT NULL,
  folders_json TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pm_repos_product ON pm_repos(product_id);

-- What customers can do today and must still be able to do after any change.
CREATE TABLE IF NOT EXISTS pm_keeps (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  text TEXT NOT NULL,
  place TEXT NOT NULL,
  why TEXT NOT NULL,
  confirmed_by TEXT,
  confirmed_at TEXT,
  dropped_by TEXT,
  dropped_at TEXT,
  dropped_why TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pm_keeps_product ON pm_keeps(product_id);

CREATE TABLE IF NOT EXISTS pm_bugs (
  id TEXT PRIMARY KEY,
  -- NULL while nobody knows which product it belongs to.
  product_id TEXT,
  guess_id TEXT,
  -- github, bolster or hq
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  -- Its words may be those of somebody outside the company, so a fix for it is never
  -- started without a person.
  from_customer INTEGER NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  page TEXT NOT NULL,
  companies_json TEXT NOT NULL,
  stops_work INTEGER NOT NULL,
  next_only INTEGER NOT NULL,
  -- open, fixed or not_a_bug
  status TEXT NOT NULL,
  -- What GitHub said about its issue when HQ last looked. Empty for other bugs.
  source_state TEXT NOT NULL,
  -- The bug this one is a copy of.
  joined_to TEXT,
  sorted_by TEXT NOT NULL,
  first INTEGER NOT NULL,
  fix_by TEXT,
  reported_by TEXT NOT NULL,
  reported_at TEXT NOT NULL,
  fixed_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (source, external_id)
);
CREATE INDEX IF NOT EXISTS idx_pm_bugs_product ON pm_bugs(product_id, status);

-- Everything a product manager does, from an idea to customers having it.
CREATE TABLE IF NOT EXISTS pm_changes (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  -- change, fix, count (the first one, which only adds counting) or undo
  kind TEXT NOT NULL,
  -- suggested, planning, plan, queued, coding (by a person, on their own computer),
  -- building, stuck, ready, merged, live or dropped
  status TEXT NOT NULL,
  title TEXT NOT NULL,
  -- person, idea or bug
  origin TEXT NOT NULL,
  -- Began with a customer's words, so a person always has to approve it.
  from_customer INTEGER NOT NULL,
  asked_by TEXT,
  bug_id TEXT,
  -- The version of a mock-up it was approved with. A later one was approved by nobody.
  mockup_id TEXT,
  undoes TEXT,
  problem TEXT NOT NULL,
  solution TEXT NOT NULL,
  proof TEXT NOT NULL,
  plan_json TEXT NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  repo TEXT,
  branch TEXT,
  pr_number INTEGER,
  pr_url TEXT,
  sha TEXT,
  steps_json TEXT NOT NULL,
  checks_json TEXT NOT NULL,
  files_json TEXT NOT NULL,
  cost_usd DOUBLE PRECISION NOT NULL,
  -- Where it stops and asks. Set again, as much further on, each time a person presses
  -- a button that sets it to work.
  limit_usd DOUBLE PRECISION NOT NULL,
  -- What the next build does on the branch there is. Empty builds the plan.
  task TEXT NOT NULL,
  -- How often it repaired failing tests by itself, and was started again.
  repairs INTEGER NOT NULL,
  restarts INTEGER NOT NULL,
  -- Renewed while a server plans or builds it. An old one means that server is gone,
  -- and none that nobody has taken it on yet. For a change that a person codes it is only
  -- the last sign of life, because a closed laptop is no reason to take it away.
  heartbeat_at TEXT,
  -- Why it stopped, or why it was dropped.
  note TEXT NOT NULL,
  ready_at TEXT,
  merged_at TEXT,
  live_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pm_changes_product ON pm_changes(product_id, status);

CREATE TABLE IF NOT EXISTS pm_messages (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  -- NULL for the product manager itself.
  author_id TEXT,
  text TEXT NOT NULL,
  change_id TEXT,
  mockup_id TEXT,
  -- File ids. With a drawing on the canvas, that is the first one.
  pictures_json TEXT NOT NULL,
  -- What a drawing on the canvas points at, in words, and where it was drawn.
  marks_json TEXT NOT NULL,
  about_json TEXT NOT NULL,
  -- When its product manager began to answer. NULL is still waiting.
  taken_at TEXT,
  failed INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pm_messages_product ON pm_messages(product_id, created_at);

CREATE TABLE IF NOT EXISTS pm_lessons (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  text TEXT NOT NULL,
  learned_from TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pm_routines (
  product_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  time TEXT NOT NULL,
  timezone TEXT NOT NULL,
  next_at TEXT NOT NULL,
  last_at TEXT,
  last_note TEXT NOT NULL,
  PRIMARY KEY (product_id, kind)
);

-- The rows of the design canvas. Pictures are file ids.
CREATE TABLE IF NOT EXISTS pm_screens (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  name TEXT NOT NULL,
  position DOUBLE PRECISION NOT NULL,
  desktop_picture TEXT,
  phone_picture TEXT,
  pictured_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pm_screens_product ON pm_screens(product_id);

-- Every version stays. The newest one of a series is the mock-up.
CREATE TABLE IF NOT EXISTS pm_mockups (
  id TEXT PRIMARY KEY,
  series_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  product_id TEXT NOT NULL,
  screen_id TEXT NOT NULL,
  change_id TEXT,
  title TEXT NOT NULL,
  note TEXT NOT NULL,
  desktop_html TEXT NOT NULL,
  phone_html TEXT NOT NULL,
  system_id TEXT NOT NULL,
  -- The screen as the code has it today, drawn because nobody added a picture yet.
  is_baseline INTEGER NOT NULL,
  turned_down INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (series_id, version)
);
CREATE INDEX IF NOT EXISTS idx_pm_mockups_product ON pm_mockups(product_id);

CREATE TABLE IF NOT EXISTS pm_systems (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- It follows this one for every value it does not set itself.
  parent_id TEXT,
  values_json TEXT NOT NULL,
  rules TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- One line per product and week (its Monday). Nothing here means not measured.
CREATE TABLE IF NOT EXISTS pm_usage (
  product_id TEXT NOT NULL,
  week TEXT NOT NULL,
  people INTEGER NOT NULL,
  uses INTEGER NOT NULL,
  everyone INTEGER,
  first_time INTEGER,
  started INTEGER,
  finished INTEGER,
  failed INTEGER,
  -- The north star `finished` counted that week. An old number stays an old number.
  north_star TEXT NOT NULL,
  PRIMARY KEY (product_id, week)
);

CREATE TABLE IF NOT EXISTS pm_people (
  product_id TEXT NOT NULL,
  week TEXT NOT NULL,
  person_id TEXT NOT NULL,
  name TEXT NOT NULL,
  company TEXT NOT NULL,
  uses INTEGER NOT NULL,
  recording_url TEXT NOT NULL,
  PRIMARY KEY (product_id, week, person_id)
);

-- When code that touches a product reached the branch customers have.
CREATE TABLE IF NOT EXISTS pm_releases (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  repo TEXT NOT NULL,
  sha TEXT NOT NULL,
  title TEXT NOT NULL,
  titles_json TEXT NOT NULL,
  at TEXT NOT NULL,
  UNIQUE (product_id, repo, sha)
);

-- Keys that let Bolster's own server send usage and bugs. Only their hash is kept.
CREATE TABLE IF NOT EXISTS pm_keys (
  id TEXT PRIMARY KEY,
  hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);

-- Single values: whether everything is paused, and how far each repo was read.
CREATE TABLE IF NOT EXISTS pm_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
