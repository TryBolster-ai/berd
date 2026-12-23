import { FileError } from "../errors.mjs";
import { inChunks, propsOf, rowOf } from "./load.mjs";
import { cleanTitle, cleanValue, wrongValue } from "./shared/index.mjs";

export const MAX_AT_ONCE = 2_000;
/* More changed rows than this and browsers load the whole list once, instead of one
   row after the other. */
const ONE_BY_ONE = 12;

/** The values as they are kept. Refuses what does not fit, instead of dropping it
    without a word. */
export function checkValues(columns, values) {
  const out = {};
  for (const [id, value] of Object.entries(values ?? {})) {
    const column = columns.find((c) => c.id === id);
    // Someone deleted the column while this was typed.
    if (!column) continue;
    const wrong = wrongValue(column, value);
    if (wrong) throw new FileError(wrong);
    out[id] = cleanValue(column, value);
  }
  return out;
}

/** The links of a cell with one more. */
function withOne(column, links, id) {
  const next = [...links, id];
  const wrong = wrongValue(column, next);
  if (wrong) throw new FileError(wrong);
  return cleanValue(column, next);
}

/** Changes what rows say in the columns. */
export function createCells({ db, loader, store, announce }) {
  /** Saves a row, and remembers what its cells said for the history. */
  const save = async (at, file, change) => {
    const cells = await store.saveRow(at.tx, at.userId, file, change);
    at.touched.add(file.id);
    if (cells.length > 0)
      at.events.push({ fileId: file.id, kind: "cells", detail: { cells } });
  };

  /**
   * A relation is kept on one side only. What is chosen on the other side is written
   * there: the rows that are chosen link to this one, and those that are not any more
   * no longer do.
   *
   * @param held the rows that change in the same step, by id
   */
  const link = async (at, column, row, wanted) => {
    const { tx, userId, held } = at;
    const other = await loader.open(userId, column.databaseId, "editor", tx);
    await store.hold(tx, other.file.id);
    const kept = other.props.columns.find((c) => c.id === column.mirrorOf);
    // A copied database shows what the first one was linked to, and leaves it alone.
    if (kept?.databaseId !== row.parent_id) return;
    const files = await loader.rows(other.file.id, tx);
    for (const found of await loader.allowed(
      userId,
      files,
      other.parents,
      "editor",
      tx,
    )) {
      const file = held.get(found.id) ?? found;
      const now = rowOf(file).props?.values?.[kept.id] ?? [];
      const has = now.includes(row.id);
      if (has === wanted.includes(file.id)) continue;
      const next = has
        ? now.filter((id) => id !== row.id)
        : withOne(kept, now, row.id);
      await save(at, file, {
        values: { [kept.id]: next.length ? next : null },
      });
    }
  };

  const changeRow = async (at, columns, row, change) => {
    const values = checkValues(columns, change.values);
    for (const column of columns)
      if (column.mirrorOf && column.id in values) {
        await link(at, column, row, values[column.id] ?? []);
        delete values[column.id];
      }
    const icon = change.icon ? String(change.icon).slice(0, 2_000) : null;
    await save(at, row, {
      title: "title" in change ? cleanTitle(change.title) : undefined,
      icon: "icon" in change ? icon : undefined,
      position: change.position,
      values,
    });
  };

  const cells = {
    /** Tells everyone which rows changed, in as few messages as makes sense. */
    async tell(databaseId, ids) {
      if (ids.size > ONE_BY_ONE) return announce(databaseId, { tree: true });
      for (const id of ids) await announce(id);
    },

    /**
     * Changes rows. All of it or nothing, so a paste over fifty cells is never half
     * done.
     *
     * @param changes `{ id, title, icon, position, values }`, with only what changes.
     *   A value of null empties the cell
     */
    async change(userId, databaseId, changes) {
      if (!Array.isArray(changes) || changes.length > MAX_AT_ONCE)
        throw new FileError(`Change at most ${MAX_AT_ONCE} rows at once`);
      const touched = new Set();
      await db.transaction(async (tx) => {
        touched.clear();
        const { file, parents } = await loader.open(
          userId,
          databaseId,
          "editor",
          tx,
        );
        const { columns } = propsOf(await store.hold(tx, file.id));
        const held = new Map();
        for (const ids of inChunks(changes.map((c) => String(c?.id ?? ""))))
          for (const f of await tx.queryAll(
            `SELECT * FROM hq_files WHERE parent_id = ? AND trashed_at IS NULL AND id IN (${ids.map(() => "?").join(",")})${tx.rowLock ?? ""}`,
            [file.id, ...ids],
          ))
            held.set(f.id, f);
        const allowed = new Set(
          await loader.allowed(
            userId,
            [...held.values()],
            parents,
            "editor",
            tx,
          ),
        );
        const at = { tx, userId, touched, held, events: [] };
        for (const change of changes) {
          const row = held.get(change.id);
          if (!row) throw new FileError("Someone deleted that row", 404);
          if (!allowed.has(row))
            throw new FileError(
              `You can look at "${row.title || "Untitled"}" but not change it`,
              403,
            );
          await changeRow(at, columns, row, change);
        }
        await store.log(tx, userId, at.events);
      });
      await cells.tell(databaseId, touched);
      return [...touched];
    },
  };
  return cells;
}
