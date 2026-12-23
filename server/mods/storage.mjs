import { ModError } from "./errors.mjs";

const MAX_VALUE = 100_000;
const MAX_KEYS = 1_000;

/**
 * What mods remember. `space` is a mod, or one person's draft of it: a draft used
 * to share the published mod's data, so trying something could spoil it for
 * everyone.
 */
export function createStorage({ db }) {
  return {
    async all(space) {
      const rows = await db.queryAll(
        "SELECT key, value_json FROM hq_mod_storage WHERE mod_id = ?",
        [space],
      );
      return Object.fromEntries(
        rows.map((r) => [r.key, JSON.parse(r.value_json)]),
      );
    },
    async set(space, key, value) {
      const name = String(key ?? "").slice(0, 200);
      const json = JSON.stringify(value ?? null);
      if (!name || json.length > MAX_VALUE)
        throw new ModError("That is too much to store in one value");
      const count = await db.queryOne(
        "SELECT COUNT(*) AS n FROM hq_mod_storage WHERE mod_id = ? AND key <> ?",
        [space, name],
      );
      if (Number(count.n) >= MAX_KEYS)
        throw new ModError("This mod has stored as much as it can");
      await db.exec(
        `INSERT INTO hq_mod_storage (mod_id, key, value_json, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(mod_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
        [space, name, json, new Date().toISOString()],
      );
    },
    delete: (space, key) =>
      db.exec("DELETE FROM hq_mod_storage WHERE mod_id = ? AND key = ?", [
        space,
        String(key ?? ""),
      ]),
    clear: (space) =>
      db.exec("DELETE FROM hq_mod_storage WHERE mod_id = ?", [space]),
  };
}
