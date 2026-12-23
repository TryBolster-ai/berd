/**
 * Which small picture belongs to which content. Nothing here checks who is asking.
 *
 * A picture belongs to the bytes it was drawn from and not to the file. So it can never
 * show something else than what is in the file: a new version has none until somebody
 * draws it, and going back to an old version brings its picture back at once. A copy
 * has the same picture as what it was copied from.
 */
export function createPreviewStore({ db, blobs, now }) {
  const store = {
    /** The id of the picture, or null. */
    async of(blobId, tx = db) {
      const row = blobId
        ? await tx.queryOne(
            "SELECT picture_id FROM hq_file_previews WHERE blob_id = ?",
            [blobId],
          )
        : null;
      return row?.picture_id ?? null;
    },

    /** Of a file as it is now. */
    async ofFile({ version_id: versionId }) {
      const row = await db.queryOne(
        "SELECT p.picture_id FROM hq_file_versions v JOIN hq_file_previews p ON p.blob_id = v.blob_id WHERE v.id = ?",
        [versionId],
      );
      return row?.picture_id ?? null;
    },

    /** Of every file as it is now, by the id of the file. For the lists. */
    async all() {
      const rows = await db.queryAll(
        `SELECT f.id, p.picture_id FROM hq_files f
         JOIN hq_file_versions v ON v.id = f.version_id
         JOIN hq_file_previews p ON p.blob_id = v.blob_id`,
      );
      return new Map(rows.map((r) => [r.id, r.picture_id]));
    },

    keep: (tx, blobId, pictureId) =>
      tx.exec(
        "INSERT INTO hq_file_previews (blob_id, picture_id, created_at) VALUES (?, ?, ?)",
        [blobId, pictureId, now()],
      ),

    /** The content is gone, and with it the picture, unless a copy still has it. */
    async forget(blobId) {
      const pictureId = await store.of(blobId);
      if (!pictureId) return;
      await db.exec("DELETE FROM hq_file_previews WHERE blob_id = ?", [blobId]);
      const used = await db.queryOne(
        "SELECT blob_id FROM hq_file_previews WHERE picture_id = ? LIMIT 1",
        [pictureId],
      );
      if (!used) await blobs.deleteBlob(pictureId);
    },
  };
  return store;
}
