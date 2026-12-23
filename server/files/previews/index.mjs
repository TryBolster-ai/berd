import { FileError } from "../errors.mjs";
import { hasContent, isPage, isPlainText } from "../kinds.mjs";
import { pageStart } from "./pageStart.mjs";
import { readPicture } from "./picture.mjs";

/* What files look like, for the grid of the Drive.

   Pictures, PDFs and videos are drawn by the browser that brings one, changes it or
   opens it: it has the file already, and can draw any of them. This server has one
   processor for the whole company and never draws. It keeps the small picture, for
   exactly those who may open the file.

   Pages and text files are shown by their first lines, which come from here. There is
   nothing to draw, and nobody can say something else about them than what is in them.
   A database needs nothing at all: the browser has its rows. */

/** Of a text file. A tile has room for some twenty lines. */
const FIRST_BYTES = 3_000;

export function createPreviews({
  db,
  blobs,
  lookup,
  versions,
  store,
  announce,
}) {
  const isDrawn = ({ kind, ext }) =>
    hasContent(kind) && !isPage(kind) && !isPlainText({ kind, ext });

  /** The picture belongs to what is in the file at this moment, or to nothing. */
  const keep = (file, rev, pictureId) =>
    db.transaction(async (tx) => {
      const now = await tx.queryOne(
        `SELECT id, rev, version_id FROM hq_files WHERE id = ?${tx.rowLock ?? ""}`,
        [file.id],
      );
      if (now?.rev !== rev)
        throw new FileError("The file was changed since", 409);
      const { blobId } = await versions.read(now, null, tx);
      if (await store.of(blobId, tx)) return false;
      await store.keep(tx, blobId, pictureId);
      return true;
    });

  return {
    /**
     * What the file looks like, for whoever may open it: `lines` of a page, the first
     * bytes of a text file, or a picture. Null when nobody has drawn one yet.
     *
     * `tag` is different whenever the answer is.
     */
    async read(userId, id) {
      const { file } = await lookup.open(userId, id, "viewer", {
        inTrash: true,
      });
      if (!hasContent(file.kind)) return null;
      const version = await versions.read(file);
      if (isPage(file.kind))
        return {
          tag: String(file.rev),
          mime: "application/json",
          data: Buffer.from(
            JSON.stringify({ lines: pageStart(JSON.parse(version.doc)) }),
          ),
        };
      if (isPlainText(file))
        return {
          tag: String(file.rev),
          mime: "application/octet-stream",
          data: version.size
            ? await blobs.getPart(version.blobId, 0, FIRST_BYTES - 1)
            : Buffer.alloc(0),
        };
      const pictureId = await store.of(version.blobId);
      const picture = pictureId && (await blobs.getBlob(pictureId));
      return picture
        ? { tag: pictureId, mime: picture.meta.mimeType, data: picture.data }
        : null;
    },

    /**
     * Takes the picture somebody's browser drew, only from those who may change the
     * file: others could make it look like something else in everyone's list.
     *
     * The first one stays until the file changes, so that ten people who open a folder
     * do not take turns.
     *
     * @param rev the save it was drawn from. Refused when there is a newer one, as the
     *   picture would show what is no longer in the file
     */
    async give(userId, id, rev, bytes) {
      const { file } = await lookup.open(userId, id, "editor");
      if (!isDrawn(file))
        throw new FileError("HQ shows the words in that kind of file");
      const { mime } = readPicture(bytes);
      const picture = await blobs.putBlob({
        filename: "preview",
        contentBuffer: bytes,
        mimeType: mime,
        // Kept apart like the files themselves, so that no other route hands it out.
        category: "file",
        uploadedBy: userId,
      });
      let isKept = false;
      try {
        isKept = await keep(file, rev, picture.id);
      } finally {
        if (!isKept) await blobs.deleteBlob(picture.id);
      }
      if (isKept) await announce(file.id);
    },
  };
}
