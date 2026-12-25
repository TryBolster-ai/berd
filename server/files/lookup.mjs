import { atLeast, createAccess } from "./access.mjs";
import { FileError, notFound } from "./errors.mjs";
import { COLLECTIONS, loadCollection } from "../workspace/collections.mjs";
import { isTemplate } from "./templates/marker.mjs";

/* UNION and not UNION ALL, so that a loop in the data ends. */
const UP = `WITH RECURSIVE up AS (
    SELECT * FROM hq_files WHERE id = ?
    UNION
    SELECT f.* FROM hq_files f JOIN up ON f.id = up.parent_id
  ) SELECT * FROM up`;
const DOWN = `WITH RECURSIVE down AS (
    SELECT * FROM hq_files WHERE id = ?
    UNION
    SELECT f.* FROM hq_files f JOIN down ON f.parent_id = down.id
  ) SELECT * FROM down`;

/** Reads files together with who may use them. Every other part goes through
    this, so none can forget to ask. */
export function createLookup({ db, admins }) {
  /* Within a change, everything is asked through `tx`, who is an admin too. Ten changes
     at once used to hold every connection to Postgres while each waited for one more,
     and all of HQ stood still for good. */
  const accessTo = async (files, tx = db) => {
    const ids = files.map((f) => f.id);
    const members = ids.length
      ? await tx.queryAll(
          `SELECT * FROM hq_file_members WHERE file_id IN (${ids.map(() => "?").join(",")})`,
          ids,
        )
      : [];
    const brains = files.some((f) => f.brain_repo_id)
      ? await loadCollection(tx, COLLECTIONS.connectedRepos)
      : [];
    return createAccess({ files, members, brains, isAdmin: await admins(tx) });
  };

  const lookup = {
    /** Every file, for the lists. `inTrash` and `inTemplate` also know what is in a
        folder that is in the trash, or in a page that is a template. */
    async all() {
      const files = await db.queryAll("SELECT * FROM hq_files");
      const members = await db.queryAll("SELECT * FROM hq_file_members");
      const brains = await loadCollection(db, COLLECTIONS.connectedRepos);
      const access = createAccess({
        files,
        members,
        brains,
        isAdmin: await admins(),
      });
      const byId = new Map(files.map((f) => [f.id, f]));
      const inSome = (ids) => {
        const isIn = (f, seen = new Set()) =>
          Boolean(f) &&
          !seen.has(f.id) &&
          (ids.has(f.id) || isIn(byId.get(f.parent_id), seen.add(f.id)));
        return (f) => isIn(f);
      };
      const those = (is) => new Set(files.filter(is).map((f) => f.id));
      return {
        files,
        access,
        inTrash: inSome(those((f) => f.trashed_at)),
        inTemplate: inSome(those(isTemplate)),
      };
    },

    /** Says of an id whether this person may open that file. */
    async seenBy(userId) {
      const { files, access } = await lookup.all();
      const ids = new Set(files.map((f) => f.id));
      return (id) => ids.has(id) && access.canSee(id)(userId);
    },

    /** Says of an id whether HQ shows that file to this person. Of what is only for
        others an admin may open everything, and has none of it in their own lists. */
    async shownTo(userId) {
      const { files, access } = await lookup.all();
      const shown = files.filter(
        ({ id }) =>
          access.canSee(id)(userId) && !access.onlyAsAdmin(userId, id),
      );
      const ids = new Set(shown.map((f) => f.id));
      return (id) => ids.has(id);
    },

    /** Its kind, the folder it is in and whether it is in the trash itself, for "Stuff",
        which has files in one tree with everything else. Says nothing of who may know
        that. Null when it is gone. */
    placeOf: (id, tx = db) =>
      tx.queryOne(
        "SELECT kind, parent_id, trashed_at FROM hq_files WHERE id = ?",
        [id],
      ),

    /** The file first, then everything it is in. */
    async withParents(id, tx = db) {
      const rows = await tx.queryAll(UP, [String(id ?? "")]);
      return rows.sort((a, b) => (b.id === id) - (a.id === id));
    },
    /** The file and everything in it. */
    withContents: (id, tx = db) => tx.queryAll(DOWN, [String(id ?? "")]),
    accessTo,

    /** Who to ask to be let in: its owner. When it belongs to HQ itself or to someone
        who left, everyone who has the same say, which is always the admins. */
    async decidersOf(file, access) {
      const people = await lookup.people();
      return people.has(file.owner_id)
        ? [file.owner_id]
        : [...people].filter((p) => access.roleOf(p, file.id) === "owner");
    },
    /** The ids of everyone in HQ now. Files also hold those of people who left. */
    people: async (tx = db) =>
      new Set((await tx.queryAll("SELECT id FROM users")).map((p) => p.id)),

    /**
     * The file, when this person may do what `needed` says. Something in the trash
     * can be read but not changed.
     */
    async open(
      userId,
      id,
      needed = "viewer",
      { inTrash = false, tx = db } = {},
    ) {
      const parents = await lookup.withParents(id, tx);
      const file = parents[0];
      if (!file) throw notFound();
      const access = await accessTo(parents, tx);
      const role = access.roleOf(userId, file.id);
      if (!role) throw notFound();
      if (!atLeast(role, needed))
        throw new FileError(REFUSED[needed] ?? REFUSED.editor, 403);
      const trashed = parents.some((f) => f.trashed_at);
      if (trashed && !inTrash && needed !== "viewer")
        throw new FileError("Take this out of the trash to change it", 409);
      return { file, parents, access, role, trashed };
    },
  };
  return lookup;
}

const REFUSED = {
  commenter: "You can only look at this file",
  editor: "You can look at this file but not change it",
  owner: "Only its owner or an admin can do that",
};
