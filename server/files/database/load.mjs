import { atLeast, showsMore } from "../access.mjs";
import { FileError } from "../errors.mjs";
import { createWorld, ME, readProps } from "./shared/index.mjs";

/* Databases and their rows as shared/ works with them. A row is a page in the
   database, and what it says in the columns is in its `props`. */

/** How far links to other databases are followed: a rollup of a rollup of a rollup. */
const MAX_HOPS = 3;
const AT_ONCE = 500;
/** What all formulas of a database may do before the rest say that it is too much. Each
    has a limit of its own, but five thousand rows with five slow ones kept all of HQ
    waiting for a minute. This is about a second. */
const ALLOWANCE = 10_000_000;
const MOST_IDS = 10_000;

const read = (json) => (json ? JSON.parse(json) : null);

/** The columns and views of a database, from its row in hq_files. */
export const propsOf = (file) => readProps(read(file.props_json));

export const rowOf = (file) => ({
  id: file.id,
  title: file.title,
  icon: file.icon,
  parentId: file.parent_id,
  position: file.position,
  props: read(file.props_json),
  createdAt: file.created_at,
  createdBy: file.created_by,
  updatedAt: file.updated_at,
  updatedBy: file.updated_by,
});

/** Pages in a database are its rows, except those that new rows are made from. */
export const isRow = (row) => !row.props?.template;

export const inChunks = (list, size = AT_ONCE) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, (i + 1) * size),
  );

export function createLoader({ db, lookup }) {
  /** Those of some files that `fits` says yes to.
      @param around everything they are in, which decides who they are for */
  const filterBy = async (files, around, tx, fits) => {
    const out = [];
    // A database engine takes only so many ids in one question.
    for (const some of inChunks(files, MOST_IDS)) {
      const access = await lookup.accessTo([...some, ...around], tx);
      out.push(...some.filter((f) => fits(access, f.id)));
    }
    return out;
  };

  const loader = {
    /** The database, when this person may do what `needed` says. */
    async open(userId, id, needed = "viewer", tx = db) {
      const found = await lookup.open(userId, id, needed, { tx });
      if (found.file.kind !== "database")
        throw new FileError("That is not a database");
      return { ...found, props: propsOf(found.file) };
    },

    /** Its rows, in the order people put them, as rows of hq_files.
        @param trashed those in the trash instead, which can come back */
    rows: (databaseId, tx = db, { trashed = false } = {}) =>
      tx.queryAll(
        `SELECT * FROM hq_files WHERE parent_id = ? AND kind = 'page' AND trashed_at IS ${trashed ? "NOT NULL" : "NULL"} ORDER BY position ASC, created_at ASC`,
        [databaseId],
      ),

    /** Those of some files that this person may do that with. */
    allowed: (userId, files, parents, needed, tx = db) =>
      filterBy(files, parents, tx, (access, id) =>
        atLeast(access.roleOf(userId, id), needed),
      ),

    /** Those of some files that everyone with this audience may see, see access.mjs. */
    openTo: (audience, files, parents, tx = db) =>
      filterBy(
        files,
        parents,
        tx,
        (access, id) => !showsMore(access.audience(id), audience),
      ),

    /**
     * Everything the cells of a database depend on, as far as this person may see it.
     *
     * @param userId null for the search index, which everyone who can open the
     *   database finds. It has nothing from elsewhere and no private rows.
     * @param audience leaves out what not everyone may see who this is for. For words
     *   that will be there for all of them
     */
    async world(userId, databaseId, tx = db, { audience = null } = {}) {
      const databases = new Map();
      const visit = async (id, hops) => {
        if (databases.has(id) || hops > MAX_HOPS) return;
        let props;
        let files;
        if (userId === null) {
          const file = await tx.queryOne(
            "SELECT * FROM hq_files WHERE id = ?",
            [id],
          );
          if (!file) return;
          props = propsOf(file);
          files = (await loader.rows(id, tx)).filter(
            (f) => f.access !== "private",
          );
        } else {
          const opened = await loader
            .open(userId, id, "viewer", tx)
            .catch(() => null);
          if (!opened) return;
          if (audience && showsMore(opened.access.audience(id), audience))
            return;
          props = opened.props;
          files = await loader.allowed(
            userId,
            await loader.rows(id, tx),
            opened.parents,
            "viewer",
            tx,
          );
          if (audience)
            files = await loader.openTo(audience, files, opened.parents, tx);
        }
        databases.set(id, {
          columns: props.columns,
          rows: files.map(rowOf).filter(isRow),
        });
        if (userId === null) return;
        for (const c of props.columns)
          if (c.type === "relation" && c.databaseId)
            await visit(c.databaseId, hops + 1);
      };
      await visit(databaseId, 0);
      const people = new Map(
        (await tx.queryAll("SELECT id, name FROM users")).map((p) => [
          p.id,
          p.name,
        ]),
      );
      const files = await fileNames(userId, databases, audience, tx);
      return createWorld({
        databases,
        people: (id) =>
          people.get(id) ?? (id === ME ? "Me" : "Someone who left"),
        files: (id) => files.get(id) ?? "",
        allowance: ALLOWANCE,
      });
    },
  };

  /** Some files, with everything they are in when `up` is set. */
  const filesBy = async (ids, tx, { up = false } = {}) => {
    const found = new Map();
    let wanted = [...ids];
    while (wanted.length > 0) {
      const next = [];
      for (const some of inChunks(wanted))
        next.push(
          ...(await tx.queryAll(
            `SELECT * FROM hq_files WHERE id IN (${some.map(() => "?").join(",")})`,
            some,
          )),
        );
      for (const f of next) found.set(f.id, f);
      const above = up ? next.map((f) => f.parent_id) : [];
      wanted = [...new Set(above)].filter((id) => id && !found.has(id));
    }
    return [...found.values()];
  };

  /**
   * What the rows and the files in cells are called. A cell can hold any file, also one
   * that whoever reads it may not open, and then it has no name.
   */
  const fileNames = async (userId, databases, audience, tx) => {
    const names = new Map();
    const wanted = new Set();
    for (const { columns, rows } of databases.values()) {
      for (const row of rows) names.set(row.id, row.title || "Untitled");
      for (const c of columns.filter((x) => x.type === "files"))
        for (const row of rows)
          for (const id of row.props?.values?.[c.id] ?? []) wanted.add(id);
    }
    const files = await filesBy(wanted, tx);
    // Most were added to the row itself, and are for whoever sees the row.
    const isInRow = (f) => !f.access && names.has(f.parent_id);
    const others = files.filter((f) => !isInRow(f));
    let seen = [];
    if (userId !== null && others.length > 0) {
      const ids = new Set(others.map((f) => f.parent_id));
      const around = await filesBy(ids, tx, { up: true });
      seen = await loader.allowed(userId, others, around, "viewer", tx);
      if (audience) seen = await loader.openTo(audience, seen, around, tx);
    }
    for (const f of [...files.filter(isInRow), ...seen])
      names.set(f.id, f.ext ? `${f.title}.${f.ext}` : f.title);
    return names;
  };

  /** Some files as rows of hq_files, whoever may see them.
      @param more `{ up: true }` for everything they are in, too */
  loader.byIds = (ids, tx = db, more = {}) => filesBy(ids, tx, more);

  /** Finds people and rows by what they are called, for text that comes in. */
  loader.finder = async (userId, world, tx = db) => {
    const people = await tx.queryAll(
      "SELECT id, name, handle, email FROM users",
    );
    const same = (a, b) => String(a ?? "").toLowerCase() === b;
    return {
      person(name) {
        const word = name.trim().toLowerCase().replace(/^@/, "");
        if (word === "me") return userId;
        const found = people.filter(
          (p) =>
            p.id === name ||
            same(p.name, word) ||
            same(p.handle, `@${word}`) ||
            same(p.email, word),
        );
        return found[0]?.id ?? null;
      },
      row(databaseId, name) {
        const byId = world.rowsById(databaseId);
        if (byId.has(name)) return name;
        const word = name.trim().toLowerCase();
        for (const row of byId.values())
          if (same(row.title, word)) return row.id;
        return null;
      },
    };
  };
  return loader;
}
