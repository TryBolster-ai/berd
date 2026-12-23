import { FileError } from "./errors.mjs";
import { extractText } from "./extract.mjs";
import { blankFile } from "./blank.mjs";
import { repoint } from "./pageLinks.mjs";
import {
  filename,
  fromFilename,
  hasContent,
  isOffice,
  isPage,
  mimeOf,
  NEW_KINDS,
} from "./kinds.mjs";

/** Where something made from a file goes: beside it, or at the top when this person
    cannot see the folder it is in. */
const besides = (file, access, userId) =>
  file.parent_id && access.canSee(file.parent_id)(userId)
    ? file.parent_id
    : null;

/** What is in files that are not pages: bytes in the blob store. */
export function createContent({
  db,
  blobs,
  lookup,
  versions,
  tree,
  pages,
  live,
  search,
  announce,
}) {
  const store = (userId, file, buffer) =>
    blobs.putBlob({
      filename: filename(file),
      contentBuffer: buffer,
      mimeType: mimeOf(file.ext),
      // Kept apart, so that the general file routes never hand one out.
      category: "file",
      uploadedBy: userId,
      metadata: {},
    });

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
     * A file someone brought. Markdown becomes a page.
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
      if (isPage(info.kind) && !inPage)
        return pages.create(userId, {
          ...input,
          ext: "",
          mime: "",
          markdown: buffer.toString("utf8"),
        });
      return content.add(userId, input, buffer, "upload");
    },

    async add(userId, input, buffer, kind) {
      const blob = await store(userId, input, buffer);
      try {
        const id = await tree.create(userId, input, async (tx, fileId) => {
          await versions.record(tx, await row(tx, fileId), {
            kind,
            authors: [userId],
            blobId: blob.id,
            size: buffer.length,
          });
        });
        await index({ ...input, id }, buffer);
        return id;
      } catch (err) {
        await versions.dropBlobs([blob.id]);
        throw err;
      }
    },

    async read(userId, id, versionId) {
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
      const version = await versions.read(file, versionId);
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
        authors: [userId],
      });
      await live.end(file.id);
      return tree.get(userId, file.id);
    },

    /** The whole file, written by one of the tabs that have it open together. Everyone
        who typed since the last time is its author.
        @param at `{ clientId, session, seq }`: what is in it, see live.mjs */
    async saveLive(userId, id, buffer, at) {
      const authors = await live.writersOf(userId, id, at);
      if (!authors) return;
      const { file } = await lookup.open(userId, id, "editor");
      await content.write(userId, file, buffer, {
        rev: null,
        kind: "edit",
        authors,
      });
      await live.saved(file.id, at);
    },

    async write(userId, file, buffer, { rev, kind, authors }) {
      if (buffer.length === 0) throw new FileError("There is nothing to save");
      const blob = await store(userId, file, buffer);
      let left;
      try {
        left = await db.transaction(async (tx) => {
          const now = await row(tx, file.id);
          if (rev !== null && rev !== now.rev)
            throw new FileError("Someone else saved this file since", 409);
          return versions.record(tx, now, {
            kind,
            authors,
            blobId: blob.id,
            size: buffer.length,
          });
        });
      } catch (err) {
        await versions.dropBlobs([blob.id]);
        throw err;
      }
      await versions.dropBlobs([left]);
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
      return content.asPrivateAs(userId, file, () =>
        content.add(
          userId,
          {
            kind: file.kind,
            title: file.title,
            ext,
            mime: mimeOf(ext),
            parentId,
          },
          buffer,
          "create",
        ),
      );
    },

    /** Brings an earlier version back as the newest, so going back can be undone. */
    async restore(userId, id, versionId) {
      const { file } = await lookup.open(userId, id, "editor");
      await live.settle(file.id);
      const version = await versions.read(file, versionId);
      if (isPage(file.kind))
        await pages.replace(userId, file.id, JSON.parse(version.doc), {
          kind: "restore",
          restoredFrom: version.id,
        });
      else {
        await db.transaction(async (tx) =>
          versions.record(tx, await row(tx, file.id), {
            kind: "restore",
            authors: [userId],
            blobId: version.blobId,
            size: version.size,
            restoredFrom: version.id,
          }),
        );
        const blob = await blobs.getBlob(version.blobId);
        if (blob) await index(file, blob.data);
        await live.end(file.id);
      }
      await announce(file.id);
    },

    /** The same content under a new name, for the person who asked. */
    async copy(userId, id, { parentId, title } = {}) {
      const { file, access } = await lookup.open(userId, id);
      const target =
        parentId !== undefined ? parentId : besides(file, access, userId);
      const made = await content.asPrivateAs(userId, file, () =>
        content.copyOne(userId, file, {
          parentId: target,
          title: title ?? `Copy of ${file.title || "Untitled"}`,
        }),
      );
      const newIds = await content.copyContents(userId, file.id, made);
      await content.pointToCopies(userId, made, newIds);
      return made;
    },

    /** Whatever is made from a file never shows people something it did not. */
    async asPrivateAs(userId, file, make) {
      const parents = await lookup.withParents(file.id);
      const before = (await lookup.accessTo(parents)).audience(file.id);
      const made = await make();
      const { access: after } = await lookup.open(userId, made);
      if (!before.everyone && after.audience(made).everyone)
        await tree.share(userId, made, { access: "private" });
      return made;
    },

    /** Pictures and pages in a copied page are copies too, so that changing or
        deleting the first page does nothing to the second. */
    async pointToCopies(userId, copyId, newIds) {
      if (newIds.size === 0) return;
      for (const id of [copyId, ...newIds.values()]) {
        const { file } = await lookup.open(userId, id);
        if (isPage(file.kind))
          await pages.replace(userId, id, (doc) => repoint(doc, newIds), {
            kind: "edit",
          });
      }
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

    async copyOne(userId, file, { parentId, title }) {
      const input = {
        kind: file.kind,
        title,
        ext: file.ext,
        mime: file.mime,
        icon: file.icon,
        cover: file.cover,
        props: file.props_json ? JSON.parse(file.props_json) : null,
        position: undefined,
        parentId,
        uploaded: true,
      };
      if (isPage(file.kind))
        return pages.create(userId, {
          ...input,
          doc: await pages.json(file.id),
        });
      if (!hasContent(file.kind)) return tree.create(userId, input);
      const { data } = await content.read(userId, file.id);
      return content.add(userId, input, data, "create");
    },

    /** Only what this person can see, one level at a time so that order is kept.
        Returns the new id for each old one. */
    async copyContents(userId, fromId, toId) {
      const newIds = new Map();
      const children = (await tree.list(userId))
        .filter((f) => f.parentId === fromId && !f.trashed)
        .sort((a, b) => a.position - b.position);
      for (const child of children) {
        const { file } = await lookup.open(userId, child.id);
        const made = await content.copyOne(userId, file, {
          parentId: toId,
          title: file.title,
        });
        // One with fewer people than its folder keeps to them.
        if (file.access === "private")
          await tree.share(userId, made, { access: "private" });
        newIds.set(file.id, made);
        for (const pair of await content.copyContents(userId, file.id, made))
          newIds.set(...pair);
      }
      return newIds;
    },
  };
  return content;
}
