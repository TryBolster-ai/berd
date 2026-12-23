import { propsOf, rowOf } from "../database/load.mjs";
import {
  columnBy,
  describeColumn,
  openFor,
  readRows,
} from "../database/said.mjs";
import { newId, TITLE, toMarkdown } from "../database/shared/index.mjs";
import { FileError } from "../errors.mjs";
import { NEW_COLUMNS } from "./steps/database.mjs";

/* The agent beside an open database. It used to read the words that search knows, which
   follow a moment later and leave out private rows, and it could change nothing.

   What it does goes the same way as what people do, cell by cell, so nobody else's work
   is overwritten. Each step is written down as it is done, with what was there before. */

/** A database for a model: the columns, and a number before each row. */
export async function readDatabase(databases, userId, databaseId) {
  const opened = await openFor(databases.loader, userId, databaseId);
  const { columns, rows, world } = opened;
  const [head, rule, ...lines] = toMarkdown(columns, rows, world).split("\n");
  return {
    seen: rows.map((r) => r.id),
    text: [
      `Columns: ${columns.map(describeColumn).join("; ")}`,
      "",
      `| Row ${head}`,
      `| --- ${rule}`,
      ...lines.map((l, i) => (l.startsWith("|") ? `| ${i + 1} ${l}` : l)),
      ...(world.ranOut()
        ? ["", "Some formulas are left empty here: too much to work out."]
        : []),
    ].join("\n"),
  };
}

/** The same people, rows or tags in another order are the same. */
const plain = (value) =>
  JSON.stringify(Array.isArray(value) ? value.toSorted() : (value ?? null));

/** What the cells of a change hold in a row. A column that shows the links of another
    database has nothing in the row itself. */
const cellsOf = ({ world, columns }, row, change) => ({
  ...("title" in change && { title: row.title }),
  values: Object.fromEntries(
    Object.keys(change.values).map((id) => {
      const column = columns.find((c) => c.id === id);
      const value = column?.mirrorOf
        ? world.value(row, column)
        : row.props?.values?.[id];
      return [id, value ?? null];
    }),
  ),
});

export function createDatabaseWork({ databases }) {
  const open = (at) => openFor(databases.loader, at.userId, at.id);
  const structure = (at, ...changes) =>
    databases.changeStructure(at.userId, at.id, changes);

  const rowId = (at, number) => {
    const id = at.seen[Number(number) - 1];
    if (!id) throw new FileError(`There is no row ${number}`);
    return id;
  };

  /** Reads rows, and adds the options they need. */
  const ready = async (at, list, ids) => {
    const opened = await open(at);
    const { rows, options } = readRows(opened, list, ids);
    if (options.length) {
      await structure(at, ...options.map((o) => ({ do: "option.add", ...o })));
      at.done.push({
        options: options.map((o) => ({ column: o.column, id: o.option.id })),
      });
    }
    return { opened, rows };
  };

  const DO = {
    async changeRows(at, { rows: asked }) {
      const ids = asked.map((r) => rowId(at, r?.row));
      const { opened, rows } = await ready(
        at,
        asked.map((r) => r.set),
        ids,
      );
      const read = (from) => {
        const byId = new Map(from.rows.map((r) => [r.id, r]));
        return rows.map((change) => {
          const row = byId.get(change.id);
          if (!row) throw new FileError("Someone deleted one of these rows");
          return cellsOf(from, row, change);
        });
      };
      const was = read(opened);
      await databases.changeRows(at.userId, at.id, rows);
      // As it is kept now, or it would look later as if someone else had changed it.
      const left = read(await open(at));
      at.done.push({
        cells: rows.map(({ id }, i) => ({ id, was: was[i], left: left[i] })),
      });
    },
    async addRows(at, { rows: asked }) {
      const { rows } = await ready(at, asked);
      const made = await databases.addRows(at.userId, at.id, { list: rows });
      at.done.push({ made });
    },
    async removeRows(at, { rows: asked }) {
      const gone = asked.map((n) => rowId(at, n));
      at.done.push({ gone });
      await databases.trashRows(at.userId, at.id, gone);
    },
    async addColumn(at, { name, type, options = [] }) {
      if (!NEW_COLUMNS.includes(type))
        throw new FileError(
          `You cannot make a "${type}" column. Use one of ${NEW_COLUMNS.join(", ")}`,
        );
      const id = newId();
      const column = {
        id,
        name,
        type,
        options: options.map((o) => ({ name: String(o) })),
      };
      await structure(at, { do: "column.add", column });
      at.done.push({ column: id });
    },
    async renameColumn(at, { column: called, name }) {
      const { columns } = await open(at);
      const { id, name: from } = columnBy(columns, called);
      const rename = { do: "column.change", id, set: { name } };
      await structure(at, rename);
      // Another one can have that name, and then it got a number behind it.
      const to = (await open(at)).columns.find((c) => c.id === id).name;
      at.done.push({ renamed: { id, from, to } });
    },
  };

  const UNDO = {
    /** Every cell that is still as the agent left it. */
    async cells(at, cells) {
      const now = await open(at);
      const byId = new Map(now.rows.map((r) => [r.id, r]));
      const back = cells.flatMap(({ id, was, left }) => {
        const row = byId.get(id);
        if (!row) return [];
        const is = cellsOf(now, row, left);
        const values = Object.entries(was.values).filter(
          ([column]) =>
            now.columns.some((c) => c.id === column) &&
            plain(is.values[column]) === plain(left.values[column]),
        );
        const title = "title" in was && is.title === left.title;
        if (values.length === 0 && !title) return [];
        return [
          {
            id,
            ...(title && { title: was.title }),
            values: Object.fromEntries(values),
          },
        ];
      });
      if (back.length) await databases.changeRows(at.userId, at.id, back);
    },
    made: (at, ids) => databases.trashRows(at.userId, at.id, ids),
    gone: (at, ids) => databases.trashRows(at.userId, at.id, ids, true),
    /** Those nobody has used since, in any row, also ones this person cannot see. */
    async options(at, options) {
      const { file } = await databases.loader.open(at.userId, at.id);
      const rows = (await databases.loader.rows(at.id)).map(rowOf);
      const unused = options.filter(
        ({ column, id }) =>
          propsOf(file)
            .columns.find((c) => c.id === column)
            ?.options?.some((o) => o.id === id) &&
          !rows.some((r) => [r.props?.values?.[column]].flat().includes(id)),
      );
      if (unused.length)
        await structure(
          at,
          ...unused.map((o) => ({ do: "option.remove", ...o })),
        );
    },
    async column(at, id) {
      const { columns } = await open(at);
      if (id !== TITLE && columns.some((c) => c.id === id))
        await structure(at, { do: "column.remove", id });
    },
    async renamed(at, { id, from, to }) {
      const { columns } = await open(at);
      if (columns.find((c) => c.id === id)?.name === to)
        await structure(at, {
          do: "column.change",
          id,
          set: { name: from },
        });
    },
  };

  /** Takes back what was written down, the last first. */
  const undo = async (userId, databaseId, done) => {
    const at = { userId, id: databaseId };
    for (const deed of done.toReversed())
      for (const [what, about] of Object.entries(deed))
        await UNDO[what](at, about);
  };

  return {
    /**
     * Carries out checked steps, all of them or none.
     *
     * @param seen the ids of the rows, in the order the agent saw them in
     * @returns what undo() needs to take it back
     */
    async carryOut(userId, databaseId, steps, seen) {
      const at = { userId, id: databaseId, seen, done: [] };
      try {
        for (const step of steps) await DO[step.do](at, step);
      } catch (err) {
        await undo(userId, databaseId, at.done);
        throw err;
      }
      return at.done;
    },
    undo,
  };
}
