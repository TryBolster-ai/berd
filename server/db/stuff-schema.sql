-- Where people put things in "Stuff", the section of the sidebar that can hold
-- everything. `id` is the kind and id of the thing, such as "channel:bugs". What nobody
-- moved has no row, and neither has what is in it by itself. Only folders are made
-- here, and only they have a title: names of private things stay where those are.
CREATE TABLE IF NOT EXISTS stuff_places (
  id TEXT PRIMARY KEY,
  -- A folder, one of HQ's own sections, or a folder of Files as "file:<id>". Empty at
  -- the top.
  parent_id TEXT,
  position DOUBLE PRECISION NOT NULL,
  title TEXT NOT NULL DEFAULT ''
);
