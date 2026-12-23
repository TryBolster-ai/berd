import crypto from "node:crypto";

/* What happened to files besides what is written in them. For databases that is also
   what their cells said before. */

const AT_ONCE = 100;

/**
 * Writes down what someone did. Many in one question, because a paste can change
 * thousands of rows.
 *
 * @param events `{ fileId, kind, detail }`
 */
export async function logEvents(tx, userId, at, events) {
  for (let i = 0; i < events.length; i += AT_ONCE) {
    const some = events.slice(i, i + AT_ONCE);
    await tx.exec(
      `INSERT INTO hq_file_events (id, file_id, user_id, kind, detail_json, created_at) VALUES ${some.map(() => "(?, ?, ?, ?, ?, ?)").join(", ")}`,
      some.flatMap(({ fileId, kind, detail = {} }) => [
        `fev-${crypto.randomUUID()}`,
        fileId,
        userId,
        kind,
        JSON.stringify(detail),
        at,
      ]),
    );
  }
}
