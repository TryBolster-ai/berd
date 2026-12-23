import crypto from "node:crypto";
import { lettersOf } from "./blame.mjs";
import { FileError } from "./errors.mjs";

/* One entry covers a stretch of work, the way Google Docs does it. Editors save
   every few seconds, and an entry for each would bury the one someone wants back. */
const LONGEST_MS = 15 * 60_000;
const PAUSE_MS = 5 * 60_000;

/* A stretch ends early when much of the file goes, so that what was deleted is
   still there in the entry before. */
const LOST = 0.7;
/* So it does when words go that were written during the stretch, because no other entry
   has them: a sentence of someone else, or a paragraph of one's own. Correcting a word
   does not end it. Someone could delete what a colleague wrote a minute ago, and it was
   nowhere any more. */
const LETTERS_OF_OTHERS = 40;
const LETTERS_OF_ONE = 200;

const time = (ms) => new Date(ms).toISOString();

/** The history of what is in a file. Nothing here checks who is asking.
    @param previews the small pictures of what is in them, which go when that goes */
export function createVersions({ db, blobs, previews, clock = Date.now }) {
  const load = (row) =>
    row && {
      id: row.id,
      seq: row.seq,
      kind: row.kind,
      name: row.name,
      authors: JSON.parse(row.authors_json),
      size: row.size_bytes,
      restoredFrom: row.restored_from,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };

  /** Whether an entry has words that would be gone when it is written over. */
  const hasMore = (head, { blame, authors }) => {
    if (!head.blame_json || !blame) return false;
    const now = lettersOf(blame);
    return [...lettersOf(head.blame_json)].some(([author, had]) => {
      const byOthers = authors.some((id) => id !== author);
      return (
        had - (now.get(author) ?? 0) >=
        (byOthers ? LETTERS_OF_OTHERS : LETTERS_OF_ONE)
      );
    });
  };

  const goesOn = (file, head, { kind, size, ...entry }, at) =>
    kind === "edit" &&
    head?.kind === "edit" &&
    size >= head.size_bytes * LOST &&
    // Someone named it to keep it as it is.
    !head.name &&
    at - Date.parse(head.updated_at) < PAUSE_MS &&
    at - Date.parse(head.created_at) < LONGEST_MS &&
    !hasMore(head, entry) &&
    // Nobody can tell whose words are in a text file.
    (file.kind !== "text" || isBySame(head, entry.authors));
  const isBySame = (head, authors) =>
    authors.every((id) => JSON.parse(head.authors_json).includes(id));

  return {
    /**
     * Adds what a file holds now to its history, as part of `tx`. Returns the
     * blob nothing refers to any more, for the caller to delete once `tx` is done.
     */
    async record(
      tx,
      file,
      {
        kind,
        authors,
        doc = null,
        blame = null,
        blobId = null,
        size,
        restoredFrom = null,
      },
    ) {
      const at = clock();
      const head = file.version_id
        ? await tx.queryOne("SELECT * FROM hq_file_versions WHERE id = ?", [
            file.version_id,
          ])
        : null;
      const grown = goesOn(file, head, { kind, size, blame, authors }, at);
      const id = grown ? head.id : `ver-${crypto.randomUUID()}`;
      if (grown)
        await tx.exec(
          "UPDATE hq_file_versions SET authors_json = ?, doc_json = ?, blame_json = ?, blob_id = ?, size_bytes = ?, updated_at = ? WHERE id = ?",
          [
            JSON.stringify([
              ...new Set([...JSON.parse(head.authors_json), ...authors]),
            ]),
            doc,
            blame,
            blobId,
            size,
            time(at),
            id,
          ],
        );
      else
        await tx.exec(
          `INSERT INTO hq_file_versions (id, file_id, seq, kind, authors_json, doc_json, blame_json, blob_id, size_bytes, restored_from, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            file.id,
            (head?.seq ?? 0) + 1,
            kind,
            JSON.stringify(authors),
            doc,
            blame,
            blobId,
            size,
            restoredFrom,
            time(at),
            time(at),
          ],
        );
      await tx.exec(
        "UPDATE hq_files SET version_id = ?, rev = rev + 1, size_bytes = ?, updated_by = ?, updated_at = ? WHERE id = ?",
        [id, size, authors.at(-1), time(at), file.id],
      );
      return grown && head.blob_id !== blobId ? head.blob_id : null;
    },

    async list(fileId) {
      const rows = await db.queryAll(
        "SELECT id, seq, kind, name, authors_json, size_bytes, restored_from, created_at, updated_at FROM hq_file_versions WHERE file_id = ? ORDER BY seq DESC",
        [fileId],
      );
      return rows.map(load);
    },

    /** One entry with its content, the newest when `versionId` is empty. */
    async read(file, versionId, tx = db) {
      const row = await tx.queryOne(
        "SELECT * FROM hq_file_versions WHERE id = ? AND file_id = ?",
        [versionId || file.version_id || "", file.id],
      );
      if (!row) throw new FileError("That version no longer exists", 404);
      return {
        ...load(row),
        doc: row.doc_json,
        blame: row.blame_json,
        blobId: row.blob_id,
      };
    },

    async name(file, versionId, name) {
      const clean = String(name ?? "")
        .trim()
        .slice(0, 120);
      await db.exec(
        "UPDATE hq_file_versions SET name = ? WHERE id = ? AND file_id = ?",
        [clean || null, String(versionId ?? ""), file.id],
      );
    },

    /**
     * Deletes those of some blobs that no entry in a history refers to. Best effort.
     *
     * Also asked for after a save that failed, and that can be a save that went well: the
     * connection to the database broke before it could say so, or telling the others
     * failed. The file was then in HQ with nothing in it.
     */
    async dropBlobs(ids) {
      for (const id of ids.filter(Boolean))
        try {
          const used = await db.queryOne(
            "SELECT id FROM hq_file_versions WHERE blob_id = ? LIMIT 1",
            [id],
          );
          if (used) continue;
          await blobs.deleteBlob(id);
          await previews.forget(id);
        } catch (err) {
          console.error("[files]", err.message);
        }
    },
  };
}
