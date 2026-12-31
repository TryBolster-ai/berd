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
  // Who makes a change on their own computer, and with which agent. Empty for one that
  // HQ's own agent makes.
  ["pm_changes", "coder_json", "TEXT"],
  // Who pressed Merge in HQ. Empty for what was merged on GitHub.
  ["pm_changes", "merged_by", "TEXT"],
  // Who asked when sending that this exact version be merged once every check passes.
  ["pm_changes", "merge_when_ready_by", "TEXT"],
  // Which press of Start a change came from, as the computer it was pressed on names it.
  // Empty for one that nobody began on a computer.
  ["pm_changes", "attempt", "TEXT"],
  // The part of input_tokens that a provider kept from before, which costs far less.
  ["ai_usage_log", "cached_tokens", "INTEGER NOT NULL DEFAULT 0"],
  // Private browser tabs in the sidebar (visible only to owner_id) and auth scope
  // ("company" via Vault vs "user" individual login) for pinned web integrations.
  ["sidebar_items", "is_private", "INTEGER NOT NULL DEFAULT 0"],
  ["sidebar_items", "owner_id", "TEXT"],
  ["sidebar_items", "auth_scope", "TEXT"],
  ["sidebar_items", "member_ids_json", "TEXT"],
  // Private Stuff folders and their invited members.
  ["stuff_places", "is_private", "INTEGER NOT NULL DEFAULT 0"],
  ["stuff_places", "owner_id", "TEXT"],
  ["stuff_places", "member_ids_json", "TEXT"],
  // Google-Drive-style external share links on files ("google" = any Google login,
  // "public" = no login required) keyed by an unguessable random token.
  ["hq_files", "public_link_mode", "TEXT"],
  ["hq_files", "public_link_token", "TEXT"],
  // Org-chart reporting lines, authority scope & custom agent gloopie avatars.
  ["users", "reports_to", "TEXT"],
  ["users", "authority", "TEXT"],
  ["agents", "reports_to", "TEXT"],
  ["agents", "authority", "TEXT"],
  ["agents", "avatar_id", "TEXT"],
  // Quiet-run skipping & non-destructive guardrails for scheduled routines.
  ["routines", "skip_quiet_runs", "INTEGER NOT NULL DEFAULT 1"],
  ["routines", "non_destructive", "INTEGER NOT NULL DEFAULT 1"],
  ["routines", "last_digest_hash", "TEXT"],
  // Subagent step trails & dated Brain citations persisted on chat messages.
  ["messages", "steps_json", "TEXT"],
  ["messages", "citations_json", "TEXT"],
];

/* What holds for those columns. It can only be said once they are there, so it cannot
   stand in the schema files, which come first. */
const RULES = [
  // Somebody whose answer from HQ got lost presses Start again. That is one change, also
  // when both come at the same moment and to two servers. Empty ones never meet.
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_pm_changes_attempt ON pm_changes(product_id, asked_by, attempt);",
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_hq_files_public_link_token ON hq_files(public_link_token);",
];

export const POSTGRES_COLUMNS = [
  ...ADDED.map(
    ([table, column, type]) =>
      `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${type};`,
  ),
  ...RULES,
].join("\n");

/** SQLite cannot skip a column that is there by itself. */
export function addSqliteColumns(sqlite) {
  for (const [table, column, type] of ADDED) {
    const have = sqlite.prepare(`PRAGMA table_info(${table})`).all();
    if (!have.some((c) => c.name === column))
      sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
  for (const rule of RULES) sqlite.exec(rule);
}
