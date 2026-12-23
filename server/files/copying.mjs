import crypto from "node:crypto";
import { hasContent, isPage } from "./kinds.mjs";
import { onceId } from "./onceId.mjs";
import { accessIn, besides } from "./madeFrom.mjs";
import { repoint, repointSettings } from "./pageLinks.mjs";

/**
 * Makes files from what others hold: a copy, and a file from a template.
 *
 * It works with a list of parts, first the file and then everything in it, each after
 * the one it is in. A template that comes with HQ is such a list too, without being a
 * file. A part is
 *
 *     { id, parentId, kind, title, icon, cover, ext, mime, props, isPrivate, read }
 *
 * where the ids are those of the first files, `parentId` is null for the first part, and
 * `read` gives what is in it: `{ doc }` for a page, `{ data, like }` for bytes.
 *
 * Every part gets its new id before the first one is made. So each is written once, with
 * its links to the others right. Copies used to be written with the old links first and
 * corrected after, which gave a new page two entries in its history, and a copied
 * database went on pointing at the rows of the first one.
 */
export function createCopying({ lookup, tree, pages, content }) {
  const readFile = async (userId, file) => {
    if (isPage(file.kind)) return { doc: await pages.json(file.id) };
    if (!hasContent(file.kind)) return {};
    const { data, version } = await content.read(userId, file.id);
    return { data, like: version.blobId };
  };

  /** Half of a copy is of no use, and looked like a whole one. What there is of it goes to
      the trash, and the person hears what went wrong. */
  const discard = async (userId, parts, ids, made) => {
    const isTop = (p) => made.has(p.id) && !made.has(p.parentId);
    // The first problem is the one to tell, and this one can come from it.
    for (const part of parts.filter(isTop))
      await tree.trash(userId, ids.get(part.id)).catch(() => {});
  };

  const makePart = async (userId, part, place, ids) => {
    const { doc, data, like, ...looks } = await copying.read(part, ids);
    const input = {
      ...place,
      ...looks,
      newId: ids.get(part.id),
      kind: part.kind,
      title: part.title,
      ext: part.ext,
      mime: part.mime,
      // Also for kinds that nobody can start in HQ, such as a picture.
      uploaded: hasContent(part.kind) && !isPage(part.kind),
    };
    if (doc) await pages.create(userId, { ...input, doc });
    else if (data) await content.add(userId, input, data, "create", { like });
    else await tree.create(userId, input);
  };

  const copying = {
    /** A file and everything in it that this person can see and that is not in the
        trash. */
    async partsOf(userId, id) {
      const { file, parents } = await lookup.open(userId, id);
      const all = await lookup.withContents(file.id);
      const access = await lookup.accessTo([...all, ...parents.slice(1)]);
      const inside = Map.groupBy(
        all.sort((a, b) => a.position - b.position),
        (f) => f.parent_id,
      );
      const parts = [];
      const add = (f, parentId) => {
        parts.push({
          id: f.id,
          parentId,
          kind: f.kind,
          title: f.title,
          icon: f.icon,
          cover: f.cover,
          ext: f.ext,
          mime: f.mime,
          props: f.props_json ? JSON.parse(f.props_json) : null,
          isPrivate: f.access === "private",
          read: () => readFile(userId, f),
        });
        for (const child of inside.get(f.id) ?? [])
          if (!child.trashed_at && access.canSee(child.id)(userId))
            add(child, f.id);
      };
      add(file, null);
      return parts;
    },

    /** The id that each part will have.
        @param key see onceId.mjs */
    idsFor: (parts, key) =>
      new Map(
        parts.map((p, i) => [
          p.id,
          onceId("file", key, i === 0 ? "" : p.id) ??
            `file-${crypto.randomUUID()}`,
        ]),
      ),

    /** What is in a part and how it looks, with every link to another part leading to
        the file that is made of that. */
    async read(part, ids) {
      const { doc, ...rest } = await part.read();
      return {
        ...rest,
        ...(doc && { doc: repoint(doc, ids) }),
        icon: repointSettings(part.icon, ids),
        cover: repointSettings(part.cover, ids),
        props: repointSettings(part.props, ids),
      };
    },

    /**
     * Makes the files, and returns the id of the first.
     *
     * @param top where the first one goes, as for any new file. What is in it with fewer
     *   people than its folder stays apart, also when the folder is shared later
     * @param ids from `idsFor`, for whoever has to know them before
     * @param there ids of those that need not be made again, when what is missing now can
     *   be asked for once more. Otherwise nothing stays when one cannot be made
     */
    async make(
      userId,
      parts,
      { parentId = null, access, ...top } = {},
      { ids = copying.idsFor(parts), there = null } = {},
    ) {
      const made = new Set();
      const placeOf = (part) =>
        part.parentId
          ? {
              parentId: ids.get(part.parentId),
              access: part.isPrivate ? "private" : null,
            }
          : { ...top, parentId, access };
      try {
        for (const part of parts.filter((p) => !there?.has(ids.get(p.id)))) {
          await makePart(userId, part, placeOf(part), ids);
          made.add(part.id);
        }
      } catch (err) {
        if (!there) await discard(userId, parts, ids, made);
        throw err;
      }
      return ids.get(parts[0]?.id);
    },

    /**
     * The same content under a new name, for the person who asked.
     *
     * @param change what is different: `title`, `parentId`, and for the row of a database
     *   its `position` and `props`
     * @param key see onceId.mjs. What is missing of a copy that the server died in the
     *   middle of is made, and nothing twice
     * @param step the step of a database that the copy is part of, see steps.mjs
     */
    async copy(
      userId,
      id,
      { parentId, title, position, props } = {},
      { key, step } = {},
    ) {
      const { file, access } = await lookup.open(userId, id);
      const place =
        parentId !== undefined ? parentId : besides(file, access, userId);
      const [first, ...rest] = await copying.partsOf(userId, id);
      const named = {
        ...first,
        title: title ?? `Copy of ${file.title || "Untitled"}`,
        props: props ?? first.props,
      };
      const parts = [named, ...rest];
      const ids = copying.idsFor(parts, key);
      const made = key && (await lookup.withContents(ids.get(id)));
      return copying.make(
        userId,
        parts,
        {
          parentId: place,
          access: await accessIn(lookup, userId, file, place),
          position,
          step,
        },
        { ids, there: made && new Set(made.map((f) => f.id)) },
      );
    },
  };
  return copying;
}
