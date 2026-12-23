/* Columns added to tables that already exist in someone's database. The schema
   files only create what is missing, so a new column in one of them would never
   reach an existing table. Only add to this list. */
const ADDED = [
  // What a person may do for the company. Empty means what anyone new may do.
  ["users", "permissions_json", "TEXT"],
  // Where a channel is in the sidebar. Empty until someone arranges them.
  ["channels", "position", "DOUBLE PRECISION"],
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
