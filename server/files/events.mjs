import crypto from "node:crypto";

/* What happened to files besides what is written in them. For databases that is also
   what their cells said before. */

const AT_ONCE = 100;

/**
 * Writes down what someone did. Many in one question, because a paste can change
 * thousands of rows.
 *
 * @param events `{ fileId, kind, detail }`, and for what happened in a database its
 *   `databaseId` and the number of the `step`, see database/past.mjs
 */
export async function logEvents(tx, userId, at, events) {
  for (let i = 0; i < events.length; i += AT_ONCE) {
    const some = events.slice(i, i + AT_ONCE);
    await tx.exec(
      `INSERT INTO hq_file_events (id, file_id, user_id, kind, detail_json, created_at, database_id, step) VALUES ${some.map(() => "(?, ?, ?, ?, ?, ?, ?, ?)").join(", ")}`,
      some.flatMap(({ fileId, kind, detail = {}, databaseId, step }) => [
        `fev-${crypto.randomUUID()}`,
        fileId,
        userId,
        kind,
        JSON.stringify(detail),
        at,
        databaseId ?? null,
        step ?? null,
      ]),
    );
  }
}
