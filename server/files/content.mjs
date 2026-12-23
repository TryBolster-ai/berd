import { FileError } from "./errors.mjs";
import { extractText } from "./extract.mjs";
import { blankFile } from "./blank.mjs";
import { accessIn, besides } from "./madeFrom.mjs";
import { repoint } from "./pageLinks.mjs";
import { readMarkdown } from "./reading/markdown.mjs";
import {
  filename,
  fromFilename,
  hasContent,
  isOffice,
  isPage,
  mimeOf,
  NEW_KINDS,
} from "./kinds.mjs";

const PLAIN = { kind: "text", mime: mimeOf("txt") };

/** What is in files that are not pages: bytes in the blob store. */
export function createContent({
  db,
  blobs,
  lookup,
  versions,
  previews,
  tree,
  pages,
  live,
  search,
  announce,
}) {
  const store = async (userId, file, buffer) => {
    try {
      return await blobs.putBlob({
        filename: filename(file),
        contentBuffer: buffer,
        mimeType: mimeOf(file.ext),
        // Kept apart, so that the general file routes never hand one out.
        category: "file",
        uploadedBy: userId,
        metadata: {},
      });
    } catch (err) {
      // Full, or not there. It used to be answered like a mistake in what was sent, so
      // an editor stopped trying to save.
      console.error("[files] could not store", file.ext, err.message);
      throw new FileError(
        "HQ has no place to store files right now. Try again in a moment.",
        503,
      );
    }
  };

  const row = (tx, id) =>
    tx.queryOne(`SELECT * FROM hq_files WHERE id = ?${tx.rowLock ?? ""}`, [id]);

  const index = async (file, buffer) => {
    try {
      await search.index(file.id, await extractText(file, buffer));
    } catch (err) {
      // A damaged file can still be kept and downloaded.
      console.error("[files] no text from", file.ext, err.message);
    }
  };

  const content = {
    /** A new file made in HQ. */
    async create(userId, input) {
      const kind = String(input.kind ?? "page");
      if (isPage(kind)) return pages.create(userId, input);
      if (!isOffice(kind)) return tree.create(userId, input);
      const made = blankFile(kind);
      return content.add(
        userId,
        { ...input, ...made, kind },
        made.data,
        "create",
      );
    },

    /**
     * A file someone brought. Markdown becomes a page, unless it is too long or too
     * strange for one. Then it is kept as the text file it is.
     *
     * @param inPage it is a picture or file in the text of the page `parentId`. It is
     *   for the same people as that page, and lists leave it out.
     */
    async upload(userId, { name, parentId, access, inPage }, buffer) {
      const info = fromFilename(name);
      const input = {
        ...info,
        parentId,
        access: inPage ? null : access,
        props: inPage ? { inPage: true } : null,
        uploaded: true,
      };
      if (!isPage(info.kind) || inPage)
        return content.add(userId, input, buffer, "upload");
      const doc = await readMarkdown(buffer.toString("utf8")).catch(() => null);
      return doc
        ? pages.create(userId, { ...input, ext: "", mime: "", doc })
        : content.add(userId, { ...input, ...PLAIN }, buffer, "upload");
    },

    /** @param like the content it is a copy of, which looks the same */
    async add(userId, input, buffer, kind, { like } = {}) {
      const blob = await store(userId, input, buffer);
      try {
        const id = await tree.create(userId, input, async (tx, fileId) => {
          await versions.record(tx, await row(tx, fileId), {
            kind,
            authors: [userId],
            blobId: blob.id,
            size: buffer.length,
          });
          const picture = await previews.of(like, tx);
          if (picture) await previews.keep(tx, blob.id, picture);
        });
        await index({ ...input, id }, buffer);
        return id;
      } catch (err) {
        await versions.dropBlobs([blob.id]);
        throw err;
      }
    },

    /** What someone may see of a file: its row, and which of its versions. */
    async versionOf(userId, id, versionId) {
      const { file } = await lookup.open(
        userId,
        id,
        versionId ? "editor" : "viewer",
        { inTrash: true },
      );
      if (!hasContent(file.kind)) throw new FileError("There is nothing in it");
      // People may be changing it together right now.
      if (!versionId && (isOffice(file.kind) || file.kind === "pdf")) {
        await live.settle(file.id);
        file.version_id = (await row(db, file.id)).version_id;
      }
      return { file, version: await versions.read(file, versionId) };
    },

    /** To hand it to someone: a page as it is, and anything else in pieces. */
    async send(userId, id, versionId) {
      const { file, version } = await content.versionOf(userId, id, versionId);
      if (isPage(file.kind)) return { file, version };
      const size = await blobs.sizeOf(version.blobId);
      if (size === null)
        throw new FileError("Its content could not be found", 404);
      const pieces = blobs.pieces(version.blobId, size);
      return { file, version, size, pieces };
    },

    /** To do something with all of it. */
    async read(userId, id, versionId) {
      const { file, version } = await content.versionOf(userId, id, versionId);
      if (isPage(file.kind)) return { file, version, data: null };
      const blob = await blobs.getBlob(version.blobId);
      if (!blob) throw new FileError("Its content could not be found", 404);
      return { file, version, data: blob.data };
    },

    /**
     * Saves over what was there, which stays in the history.
     *
     * @param rev what the person had open. Saving is refused when someone else
     *   saved since, so nobody's work is replaced without them knowing.
     */
    async save(userId, id, buffer, { rev, kind = "edit" }) {
      const { file } = await lookup.open(userId, id, "editor");
      if (!hasContent(file.kind) || isPage(file.kind))
        throw new FileError("That kind of file is not saved this way");
      // What people are typing in it goes in the history first.
      await live.settle(file.id);
      await content.write(userId, file, buffer, {
        rev,
        kind,
        inPlace: (put) => live.replace(file.id, () => put([userId])),
      });
      return tree.get(userId, file.id);
    },

    /** The whole file, written by one of the tabs that have it open together. Everyone
        who typed since the last time is its author.
        @param at `{ clientId, session, seq }`: what is in it, see live.mjs */
    async saveLive(userId, id, buffer, at) {
      if (!(await live.writersOf(userId, id, at))) return;
      const { file } = await lookup.open(userId, id, "editor");
      await content.write(userId, file, buffer, {
        rev: null,
        kind: "edit",
        inPlace: (put) => live.save(userId, file.id, at, put),
      });
    },

    /** @param inPlace calls what it gets, with the authors, at a moment when nothing
        else happens to the list of an open file. It gives null when the file has
        something newer by then, and nothing is stored. */
    async write(userId, file, buffer, { rev, kind, inPlace }) {
      if (buffer.length === 0) throw new FileError("There is nothing to save");
      const blob = await store(userId, file, buffer);
      const put = (authors) =>
        db.transaction(async (tx) => {
          const now = await row(tx, file.id);
          if (rev !== null && rev !== now.rev)
            throw new FileError("Someone else saved this file since", 409);
          const left = await versions.record(tx, now, {
            kind,
            authors,
            blobId: blob.id,
            size: buffer.length,
          });
          return { left };
        });
      let stored;
      try {
        stored = await inPlace(put);
      } catch (err) {
        await versions.dropBlobs([blob.id]);
        throw err;
      }
      if (!stored) return versions.dropBlobs([blob.id]);
      await versions.dropBlobs([stored.left]);
      await index(file, buffer);
      await announce(file.id);
    },

    /**
     * An old or foreign office file as one that can be edited, beside the first one,
     * which stays as it is. Nothing is lost that way when the new kind cannot hold
     * everything, such as macros.
     *
     * @param buffer the new file, written by the office editor
     */
    async convert(userId, id, buffer) {
      const { file, access } = await lookup.open(userId, id);
      if (!isOffice(file.kind))
        throw new FileError("Only office files can be converted");
      const ext = NEW_KINDS[file.kind];
      const parentId = besides(file, access, userId);
      return content.add(
        userId,
        {
          kind: file.kind,
          title: file.title,
          ext,
          mime: mimeOf(ext),
          parentId,
          access: await accessIn(lookup, userId, file, parentId),
        },
        buffer,
        "create",
      );
    },

    /** Brings an earlier version back as the newest, so going back can be undone. */
    async restore(userId, id, versionId) {
      const { file } = await lookup.open(userId, id, "editor");
      await live.settle(file.id);
      if (isPage(file.kind)) {
        const version = await versions.read(file, versionId);
        await pages.replace(userId, file.id, JSON.parse(version.doc), {
          kind: "restore",
          restoredFrom: version.id,
        });
      } else {
        const version = await live.replace(file.id, () =>
          db.transaction(async (tx) => {
            const now = await row(tx, file.id);
            // Read in here, because the newest entry gets another blob with every save.
            const then = await versions.read(file, versionId, tx);
            await versions.record(tx, now, {
              kind: "restore",
              authors: [userId],
              blobId: then.blobId,
              size: then.size,
              restoredFrom: then.id,
            });
            return then;
          }),
        );
        const blob = await blobs.getBlob(version.blobId);
        if (blob) await index(file, blob.data);
      }
      await announce(file.id);
    },

    /** An imported page is written before the files it links to have an id. This puts
        the real ones in. `ids` has the new one for each one in the page. */
    async repointPage(userId, id, ids) {
      const { file } = await lookup.open(userId, id, "editor");
      if (!isPage(file.kind)) throw new FileError("That is not a page");
      const newIds = new Map(
        Object.entries(ids ?? {}).map(([from, to]) => [from, String(to)]),
      );
      await pages.replace(userId, file.id, (doc) => repoint(doc, newIds), {
        kind: "edit",
      });
    },
  };
  return content;
}
