import { writtenPage } from "./agent/written.mjs";
import { outsideIn } from "./agent/shared/outside.mjs";
import { FileError } from "./errors.mjs";
import { isPage } from "./kinds.mjs";

/** Whoever reads for nobody in particular: a mod's code on HQ's server. */
export const FOR_EVERYONE = { userId: null, isAuthor: false };

/**
 * Whether a mod may use a file. The browser follows the same rule, see
 * src/features/bolster-hq/mods/runtime/modFiles.ts.
 *
 * A mod can store what it reads for everyone who uses it, so it gets what everyone in
 * the company can open. A file for fewer people it gets only while the mod's own author
 * is looking. Nobody's mod gets what someone sees just because they are an admin: they
 * would be handing out a colleague's private file without ever having opened it. What
 * is in the trash is gone for mods.
 *
 * @param reader `{ userId, isAuthor }`: who is looking, and whether the mod is theirs
 */
export const mayUse = ({ access, trashed }, fileId, { userId, isAuthor }) =>
  !trashed &&
  (access.audience(fileId).everyone !== null ||
    (isAuthor &&
      access.canSee(fileId)(userId) &&
      !access.onlyAsAdmin(userId, fileId)));

/**
 * Files as mods use them.
 *
 * Mods name a file by its `path`: where it is in the company brain, which was the only
 * place for files when the first mods were made, and the id of any other.
 */
export function createFilesForMods({
  db,
  lookup,
  tree,
  pages,
  content,
  databases,
  search,
}) {
  const find = async (path, reader) => {
    const named = await db.queryAll(
      "SELECT id FROM hq_files WHERE (id = ? OR brain_path = ?) AND kind <> 'folder'",
      [String(path ?? ""), String(path ?? "")],
    );
    for (const { id } of named) {
      const parents = await lookup.withParents(id);
      const access = await lookup.accessTo(parents);
      const trashed = parents.some((f) => f.trashed_at);
      if (mayUse({ access, trashed }, id, reader)) return parents[0];
    }
    return null;
  };

  /** What everyone who can open the file reads in it. */
  const textOf = (file) => {
    if (isPage(file.kind)) return pages.markdown(file.id);
    if (file.kind === "database") return databases.openMarkdown(file.id);
    return search.text(file.id);
  };

  const describe = (file) => ({
    path: file.brain_path ?? file.id,
    title: file.title || "Untitled",
    kind: file.kind,
    updated: file.updated_at.slice(0, 10),
  });

  return {
    /** Every file that is open to everyone, the last changed first. Folders, the rows of
        databases and templates are left out. `summary` is what a page in the company
        brain says. */
    async list() {
      const { files, access, inTrash, inTemplate } = await lookup.all();
      const docs = await db.queryAll(
        "SELECT repo_id, path, summary FROM brain_docs",
      );
      const said = new Map(
        docs.map((d) => [`${d.repo_id}\n${d.path}`, d.summary]),
      );
      const databaseIds = new Set(
        files.filter((f) => f.kind === "database").map((f) => f.id),
      );
      return files
        .filter(
          (f) =>
            f.kind !== "folder" &&
            !databaseIds.has(f.parent_id) &&
            !JSON.parse(f.props_json ?? "null")?.inPage &&
            !inTemplate(f) &&
            mayUse({ access, trashed: inTrash(f) }, f.id, FOR_EVERYONE),
        )
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .map((f) => ({
          ...describe(f),
          summary: said.get(`${f.brain_repo_id}\n${f.brain_path}`) ?? "",
        }));
    },

    /** One file with its text, or null when there is none that the mod may use. */
    async read(path, reader) {
      const file = await find(path, reader);
      return file && { ...describe(file), text: await textOf(file) };
    },

    /**
     * Changes a page, or makes a new one when there is no `path`, for someone who just
     * used the mod and may do that themselves. Returns the file.
     *
     * Pictures and cards from other websites become links. A mod cannot send anything
     * out of HQ, and a picture whose address has a company's words in it would do it.
     */
    async save({ path, title, text }, reader) {
      const { userId } = reader;
      const name = String(title ?? "").trim();
      if (!path) {
        if (!name) throw new FileError("The file needs a title");
        const doc = await writtenPage(String(text ?? ""), "");
        const id = await content.create(userId, {
          kind: "page",
          title: name,
          doc,
        });
        return tree.get(userId, id);
      }
      const found = await find(path, reader);
      if (!found)
        throw new FileError("That file is not available to this mod", 404);
      const { file } = await lookup.open(userId, found.id, "editor");
      if (text != null) {
        if (!isPage(file.kind))
          throw new FileError("A mod can only write in pages");
        // Only addresses that show something in the page now. One that is just named in
        // it may have been put there by the mod itself.
        const given = outsideIn(await pages.json(file.id)).join("\n");
        await pages.replace(
          userId,
          file.id,
          await writtenPage(String(text), given),
        );
      }
      if (name && name !== file.title)
        await tree.update(userId, file.id, { title: name });
      return tree.get(userId, file.id);
    },
  };
}
