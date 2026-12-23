import { JsonText } from "../jsonText.mjs";
import { ModError } from "./errors.mjs";

const MAX_VALUE = 100_000;
const MAX_KEYS = 1_000;
/** All values of one mod together. A mod can read them all at once, and used to be
    able to store enough to use up the server's memory by doing so. */
const MAX_TOTAL = 5_000_000;

/**
 * What mods remember. `space` is a mod, or one person's draft of it: a draft used
 * to share the published mod's data, so trying something could spoil it for
 * everyone.
 */
export function createStorage({ db }) {
  const now = () => new Date().toISOString();
  const nameOf = (key) => String(key ?? "").slice(0, 200);
  const checkRoom = async (tx, space, name, json) => {
    if (!name || json.length > MAX_VALUE)
      throw new ModError("That is too much to store in one value");
    const others = await tx.queryOne(
      `SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(value_json)), 0) AS size
       FROM hq_mod_storage WHERE mod_id = ? AND key <> ?`,
      [space, name],
    );
    if (
      Number(others.n) >= MAX_KEYS ||
      Number(others.size) + json.length > MAX_TOTAL
    )
      throw new ModError("This mod has stored as much as it can");
  };

  return {
    /** Every value by its key, as JSON text. */
    async all(space) {
      const rows = await db.queryAll(
        "SELECT key, value_json FROM hq_mod_storage WHERE mod_id = ?",
        [space],
      );
      const entries = rows.map(
        (r) => `${JSON.stringify(r.key)}:${r.value_json}`,
      );
      return new JsonText(`{${entries.join(",")}}`);
    },
    /** One value as JSON text, or null. */
    async get(space, key) {
      const row = await db.queryOne(
        "SELECT value_json FROM hq_mod_storage WHERE mod_id = ? AND key = ?",
        [space, nameOf(key)],
      );
      return row ? new JsonText(row.value_json) : null;
    },
    async set(space, key, value) {
      const name = nameOf(key);
      const json = JSON.stringify(value ?? null);
      await checkRoom(db, space, name, json);
      await db.exec(
        `INSERT INTO hq_mod_storage (mod_id, key, value_json, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(mod_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
        [space, name, json, now()],
      );
    },
    /**
     * Adds to a number and returns the sum. Reading it, adding and setting it loses
     * counts when two people do it at the same moment.
     */
    add(space, key, by) {
      const name = nameOf(key);
      if (typeof by !== "number" || !Number.isFinite(by))
        throw new ModError("Only a number can be added");
      return db.transaction(async (tx) => {
        await checkRoom(tx, space, name, "0");
        // First there, then held: a row that is not there cannot be held.
        await tx.exec(
          `INSERT INTO hq_mod_storage (mod_id, key, value_json, updated_at) VALUES (?, ?, '0', ?)
           ON CONFLICT(mod_id, key) DO NOTHING`,
          [space, name, now()],
        );
        const row = await tx.queryOne(
          `SELECT value_json FROM hq_mod_storage WHERE mod_id = ? AND key = ?${tx.rowLock}`,
          [space, name],
        );
        const had = JSON.parse(row.value_json);
        const sum = had + by;
        if (typeof had !== "number" || !Number.isFinite(sum))
          throw new ModError(`"${name}" does not hold a number`);
        await tx.exec(
          "UPDATE hq_mod_storage SET value_json = ?, updated_at = ? WHERE mod_id = ? AND key = ?",
          [JSON.stringify(sum), now(), space, name],
        );
        return sum;
      });
    },
    delete: (space, key) =>
      db.exec("DELETE FROM hq_mod_storage WHERE mod_id = ? AND key = ?", [
        space,
        nameOf(key),
      ]),
    clear: (space) =>
      db.exec("DELETE FROM hq_mod_storage WHERE mod_id = ?", [space]),
  };
}
