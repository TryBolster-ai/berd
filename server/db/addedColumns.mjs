/* Columns added to tables that already exist in someone's database. The schema
   files only create what is missing, so a new column in one of them would never
   reach an existing table. Only add to this list. */
const ADDED = [
  // What a person may do for the company. Empty means what anyone new may do.
  ["users", "permissions_json", "TEXT"],
  // Where a channel is in the sidebar. Empty until someone arranges them.
  ["channels", "position", "DOUBLE PRECISION"],
  // What a brain document said when it and its page were last the same.
  ["hq_files", "brain_seen", "TEXT"],
  // When a message is to be read for the company brain, see brains/chatReview.mjs.
  // Empty for all there were before, and once that is done.
  ["messages", "brain_review", "TEXT"],
  // Why a mod's server code stopped by itself, and the end of its web address.
  ["hq_mods", "paused_reason", "TEXT"],
  ["hq_mods", "hook_token", "TEXT"],
  // How often in a row that code failed when it ran by itself.
  ["hq_mods", "failures", "INTEGER NOT NULL DEFAULT 0"],
  // What the check found in a draft, and which version of it was checked.
  ["hq_mod_drafts", "review_json", "TEXT"],
  // For what happened in a database: which one, and in which of its steps. Empty for
  // what happened before HQ kept steps. See server/files/database/past.mjs.
  ["hq_file_events", "database_id", "TEXT"],
  ["hq_file_events", "step", "INTEGER"],
  // Whether several agents plan and check a change, and the models picked for it alone.
  ["pm_changes", "deep", "INTEGER NOT NULL DEFAULT 0"],
  ["pm_changes", "agents_json", "TEXT NOT NULL DEFAULT '{}'"],
  // Which time a server took it on. Whoever holds another one has to let go of it.
  ["pm_changes", "claim", "TEXT NOT NULL DEFAULT ''"],
  // The part of input_tokens that a provider kept from before, which costs far less.
  ["ai_usage_log", "cached_tokens", "INTEGER NOT NULL DEFAULT 0"],
];

export const POSTGRES_COLUMNS = ADDED.map(
  ([table, column, type]) =>
    `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${type};`,
).join("\n");

/** SQLite cannot skip a column that is there by itself. */
export function addSqliteColumns(sqlite) {
  for (const [table, column, type] of ADDED) {
    const have = sqlite.prepare(`PRAGMA table_info(${table})`).all();
    if (!have.some((c) => c.name === column))
      sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
}
