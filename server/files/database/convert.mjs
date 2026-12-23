import { FileError } from "../errors.mjs";
import { rowOf } from "./load.mjs";
import { cleanValue, convertColumn } from "./shared/index.mjs";
import { saying } from "./store.mjs";

/* Another type for a column. shared/convert.mjs reads the cells. Here is whose words
   those are, because what a cell only pointed to is written into the database, for
   everyone who can see it. */

/** What these show is kept in other files, which can be for fewer people. */
const POINTS_ELSEWHERE = ["relation", "files", "rollup", "formula"];
const isOpened = (from, to) =>
  POINTS_ELSEWHERE.includes(from.type) && to?.type !== "relation";

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fits = (column, value) => same(cleanValue(column, value), value);

/** How much of a cell is in the first world and not in the second: names, and one for
    something that HQ works out and that comes to something else there. */
const missing = (row, column, mine, theirs) => {
  if (!["relation", "files"].includes(column.type))
    return Number(mine.text(row, column) !== theirs.text(row, column));
  const [all, some] = [mine, theirs].map(
    (world) =>
      (world.value(row, column) ?? []).filter((id) => world.names.file(id))
        .length,
  );
  return all - some;
};

const checkAllowance = (...worlds) => {
  // What was left empty would be kept as empty.
  if (worlds.some((world) => world.ranOut()))
    throw new FileError("There is too much to work out to change that");
};

/**
 * Of values that were read for rows in which nobody chose the new type, those that go into
 * them. What has no form there stays, and looks empty. But a word in place of an option is
 * kept under the id of that option, and a column for text would show the id.
 */
const thatFit = (column, values) =>
  [...values].filter(([, value]) => value !== null && fits(column, value));

export function createConversion({ loader }) {
  /** Reads cells for this person. `world` has nothing in it that not everyone who can
      see the database may see, when the cells point to that. */
  const reading = async (at, from, to) => {
    const { tx, userId } = at.step;
    const mine = await loader.world(userId, at.id, tx);
    const world = isOpened(from, to)
      ? await loader.world(userId, at.id, tx, { audience: at.audience })
      : mine;
    const find = await loader.finder(userId, mine, tx);
    const read = (files, type) =>
      saying(() => convertColumn(from, type, files.map(rowOf), world, find));
    return { mine, world, read };
  };

  /** The rows with which this person may do what is `needed`, and all others: also those
      in the trash, which can come back. */
  const byRight = async (at, needed) => {
    const { tx, userId } = at.step;
    const rows = await loader.rows(at.id, tx);
    const trashed = await loader.rows(at.id, tx, { trashed: true });
    const theirs = await loader.allowed(userId, rows, at.parents, needed, tx);
    const isTheirs = new Set(theirs);
    const others = rows.filter((f) => !isTheirs.has(f));
    return { theirs, others: [...others, ...trashed] };
  };

  return {
    /**
     * Reads a column as another type.
     *
     * Of rows, files and databases that not everyone who can see this one may see, the
     * names and values are left out. They used to be written into it for all to read.
     *
     * A row for fewer people keeps what it says to itself in the same way: its words
     * become no option that is not there already. The cell looks empty then, and says
     * the same as before when the column gets its old type back.
     *
     * Rows this person does not see, and those in the trash, are read too, without a word
     * about them. They used to be left alone, and then showed the id of an option in place
     * of a word.
     *
     * @param at see sides.mjs, with the `parents` of the database and its `audience`
     * @returns the new `column`, the new `values` by row, the `files` of all rows, and in
     *   `leftOut` how many `names` and `rows` that is
     */
    async convert(at, column, to) {
      const { tx } = at.step;
      const { mine, world, read } = await reading(at, column, to);
      const { theirs: files, others } = await byRight(at, "viewer");
      const open = new Set(
        await loader.openTo(at.audience, files, at.parents, tx),
      );
      const made = read([...open], to);
      const leftOut = { names: 0, rows: 0 };
      const shut = new Map(
        files.filter((f) => !open.has(f)).map((f) => [f.id, f]),
      );
      const { values: inShut } = read([...shut.values()], made.column);
      for (const [id, value] of inShut) {
        const kept = rowOf(shut.get(id)).props.values?.[column.id] ?? null;
        if (
          value === null
            ? kept === null || !fits(made.column, kept)
            : fits(made.column, value)
        )
          made.values.set(id, value);
        // Otherwise it is empty, or says again what it said before the last change.
        else if (value !== null) leftOut.rows += 1;
      }
      const { values: inOthers } = read(others, made.column);
      for (const [id, value] of thatFit(made.column, inOthers))
        made.values.set(id, value);
      if (isOpened(column, to))
        for (const row of files.map(rowOf))
          leftOut.names += missing(row, column, mine, world);
      checkAllowance(world, mine);
      return {
        column: made.column,
        values: made.values,
        files: [...files, ...others],
        leftOut,
      };
    },

    /**
     * What some rows say in a column that has its new type and options already.
     *
     * @param from the column as it is for these cells
     * @returns the new values by the id of the row, of those that have one
     */
    async readAs(at, files, from, to) {
      if (files.length === 0) return new Map();
      const { mine, world, read } = await reading(at, from, to);
      const { values } = read(files, to);
      checkAllowance(world, mine);
      return new Map(thatFit(to, values));
    },

    /** The rows that this person may not change, also those they do not see. */
    notTheirs: async (at) => (await byRight(at, "editor")).others,
  };
}
