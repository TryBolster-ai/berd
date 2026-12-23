import { HQ_ITSELF } from "./brain.mjs";

/** Where an id opens a file, or something said about one. */
const OPENS = [
  ["hq_files", "owner_id"],
  ["hq_file_members", "user_id"],
  ["hq_file_chats", "user_id"],
  ["hq_file_notices", "user_id"],
];

/** Whether files are kept under a person's id, now or since they left. The pages of the
    company brain belong to HQ itself, so nobody can ever be called that. */
export async function hasFiles(db, id) {
  if (id === HQ_ITSELF) return true;
  for (const [table, column] of OPENS)
    if (
      await db.queryOne(
        `SELECT ${column} FROM ${table} WHERE ${column} = ? LIMIT 1`,
        [id],
      )
    )
      return true;
  return false;
}
