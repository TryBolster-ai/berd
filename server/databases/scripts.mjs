import crypto from "node:crypto";

/* The scripts people keep with a database, and how each run of them went.

   A script belongs to who made it, and only they see it. Others on the same database have
   their own, because what someone tries out there can hold things that are not for them.

   The rows a run found are never kept: they are the customer's data, and HQ is not where
   that belongs. */

const newId = (kind) => `${kind}-${crypto.randomBytes(8).toString("hex")}`;
const nowIso = () => new Date().toISOString();
const hashOf = (text) => crypto.createHash("sha256").update(text).digest("hex");

/** How many runs of a script are kept. */
const KEPT_RUNS = 50;
/** Of a script with more statements, only the first ones are kept with a run. */
const KEPT_STATEMENTS = 2_000;
const asKept = (all) => JSON.stringify(all.slice(0, KEPT_STATEMENTS));
/** After this long without a sign of it, the server that ran a script is gone. */
const LOST_MS = 60_000;

export async function ensureScriptsSchema(adapter) {
  for (const sql of [
    `CREATE TABLE IF NOT EXISTS hq_database_scripts (
      id TEXT PRIMARY KEY,
      database_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      name TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      running TEXT,
      running_seen TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS hq_database_runs (
      id TEXT PRIMARY KEY,
      script_id TEXT NOT NULL,
      database_id TEXT NOT NULL,
      person_id TEXT NOT NULL,
      script_name TEXT NOT NULL,
      text_hash TEXT NOT NULL,
      status TEXT NOT NULL,
      total INTEGER NOT NULL,
      done INTEGER NOT NULL DEFAULT 0,
      statements_json TEXT NOT NULL DEFAULT '[]',
      error TEXT,
      undone_from INTEGER,
      started_at TEXT NOT NULL,
      finished_at TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_hq_database_scripts_owner
      ON hq_database_scripts(owner_id, database_id)`,
    `CREATE INDEX IF NOT EXISTS idx_hq_database_runs_script
      ON hq_database_runs(script_id, started_at)`,
  ])
    await adapter.exec(sql);
}

/** What goes with a database that is removed. */
export async function forgetScripts(tx, databaseId) {
  await tx.exec("DELETE FROM hq_database_scripts WHERE database_id = ?", [
    databaseId,
  ]);
  await tx.exec("DELETE FROM hq_database_runs WHERE database_id = ?", [
    databaseId,
  ]);
}

const isLost = (seen) => !seen || Date.now() - Date.parse(seen) > LOST_MS;

function toRun(row) {
  if (!row) return null;
  /* A server that was ended in the middle could not write down how it went. Nobody knows
     then, and HQ says that instead of "running" for good. */
  const lost =
    row.status === "running" &&
    (row.running !== row.id || isLost(row.running_seen));
  return {
    id: row.id,
    scriptId: row.script_id,
    scriptName: row.script_name,
    status: lost ? "lost" : row.status,
    total: Number(row.total),
    done: Number(row.done),
    error: row.error ?? null,
    undoneFrom: row.undone_from === null ? null : Number(row.undone_from),
    startedAt: row.started_at,
    finishedAt: row.finished_at ?? null,
  };
}

const toScript = (row, lastRun = null) => ({
  id: row.id,
  databaseId: row.database_id,
  name: row.name,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  lastRun,
});

/* With the two columns of the script that say whether it still runs. */
const RUNS = `SELECT r.id, r.script_id, r.script_name, r.status, r.total, r.done, r.error,
    r.undone_from, r.started_at, r.finished_at, s.running, s.running_seen
  FROM hq_database_runs r LEFT JOIN hq_database_scripts s ON s.id = r.script_id`;

export function createScriptStore(adapter) {
  const rowOf = (id, personId) =>
    adapter.queryOne(
      "SELECT * FROM hq_database_scripts WHERE id = ? AND owner_id = ?",
      [id, personId],
    );
  const lastRunOf = (id, personId) =>
    adapter.queryOne(
      `${RUNS} WHERE r.script_id = ? AND r.person_id = ? ORDER BY r.started_at DESC LIMIT 1`,
      [id, personId],
    );

  return {
    /** Someone's scripts on all databases, in the order they made them, without the text. */
    async list(personId) {
      const scripts = await adapter.queryAll(
        `SELECT id, database_id, name, created_at, updated_at FROM hq_database_scripts
         WHERE owner_id = ? ORDER BY created_at ASC, id ASC`,
        [personId],
      );
      const runs = await adapter.queryAll(
        `${RUNS} WHERE r.person_id = ? AND r.started_at = (
           SELECT MAX(started_at) FROM hq_database_runs WHERE script_id = r.script_id
         )`,
        [personId],
      );
      const last = new Map(runs.map((r) => [r.script_id, toRun(r)]));
      return scripts.map((row) => toScript(row, last.get(row.id)));
    },

    /** One script with its text, and with each statement of its last run as long as the
        text is still the one that ran. Otherwise the places would be wrong. */
    async get(id, personId) {
      const row = await rowOf(id, personId);
      if (!row) return null;
      const last = await lastRunOf(id, personId);
      const kept = last
        ? await adapter.queryOne(
            "SELECT text_hash, statements_json FROM hq_database_runs WHERE id = ?",
            [last.id],
          )
        : null;
      return {
        ...toScript(row, toRun(last)),
        body: row.body,
        statements:
          kept?.text_hash === hashOf(row.body)
            ? JSON.parse(kept.statements_json)
            : [],
      };
    },

    /** @param id and `createdAt` of one that was deleted a moment ago, to bring it back
          with its runs, where it was among the others */
    async create({ id, createdAt, databaseId, personId, name, body = "" }) {
      const taken = await adapter.queryAll(
        "SELECT name FROM hq_database_scripts WHERE owner_id = ? AND database_id = ?",
        [personId, databaseId],
      );
      const names = new Set(taken.map((s) => s.name));
      let n = 1;
      while (names.has(`Script ${n}`)) n++;
      const now = nowIso();
      const made = id || newId("script");
      await adapter.exec(
        `INSERT INTO hq_database_scripts (id, database_id, owner_id, name, body, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
        [
          made,
          databaseId,
          personId,
          name || `Script ${n}`,
          body,
          createdAt || now,
          now,
        ],
      );
      return this.get(made, personId);
    },

    async update(id, { name, body }) {
      for (const [column, value] of Object.entries({ name, body }))
        if (value !== undefined)
          await adapter.exec(
            `UPDATE hq_database_scripts SET ${column} = ?, updated_at = ? WHERE id = ?`,
            [value, nowIso(), id],
          );
    },

    /** Its runs stay, so that bringing it back brings them back too. */
    remove: (id) =>
      adapter.exec("DELETE FROM hq_database_scripts WHERE id = ?", [id]),

    /** Someone's latest runs on a database. */
    async runs(databaseId, personId, limit = 10) {
      const rows = await adapter.queryAll(
        `${RUNS} WHERE r.database_id = ? AND r.person_id = ? ORDER BY r.started_at DESC LIMIT ${Number(limit)}`,
        [databaseId, personId],
      );
      return rows.map(toRun);
    },

    /**
     * Writes down that a script runs now. Gives null when it already does, on any server:
     * twice at the same time, each run waits for what the other one locked.
     */
    async begin({ script, personId, statements }) {
      const id = newId("run");
      const now = nowIso();
      await adapter.exec(
        `UPDATE hq_database_scripts SET running = ?, running_seen = ?
         WHERE id = ? AND (running IS NULL OR running_seen < ?)`,
        [id, now, script.id, new Date(Date.now() - LOST_MS).toISOString()],
      );
      const { running } = (await rowOf(script.id, personId)) ?? {};
      if (running !== id) return null;
      await adapter.exec(
        `INSERT INTO hq_database_runs (id, script_id, database_id, person_id, script_name, text_hash, status, total, started_at)
         VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?)`,
        [
          id,
          script.id,
          script.databaseId,
          personId,
          script.name,
          hashOf(script.body),
          statements.length,
          now,
        ],
      );
      await adapter.exec(
        `DELETE FROM hq_database_runs WHERE script_id = ? AND id NOT IN (
           SELECT id FROM hq_database_runs WHERE script_id = ? ORDER BY started_at DESC LIMIT ${KEPT_RUNS}
         )`,
        [script.id, script.id],
      );
      return toRun(await lastRunOf(script.id, personId));
    },

    /** Says that a run still goes on, and how far it is, for who opens its page later. */
    async keep({ id, scriptId }, done, all) {
      await adapter.exec(
        "UPDATE hq_database_scripts SET running_seen = ? WHERE id = ? AND running = ?",
        [nowIso(), scriptId, id],
      );
      // One that ended meanwhile has said the last word.
      await adapter.exec(
        "UPDATE hq_database_runs SET done = ?, statements_json = ? WHERE id = ? AND status = 'running'",
        [done, asKept(all), id],
      );
    },

    async finish({ id, scriptId }, { status, done, error, undoneFrom, all }) {
      await adapter.exec(
        `UPDATE hq_database_runs SET status = ?, done = ?, error = ?, undone_from = ?, statements_json = ?, finished_at = ?
         WHERE id = ?`,
        [
          status,
          done,
          error ?? null,
          undoneFrom ?? null,
          asKept(all),
          nowIso(),
          id,
        ],
      );
      await adapter.exec(
        "UPDATE hq_database_scripts SET running = NULL, running_seen = NULL WHERE id = ? AND running = ?",
        [scriptId, id],
      );
      return toRun(await adapter.queryOne(`${RUNS} WHERE r.id = ?`, [id]));
    },
  };
}
