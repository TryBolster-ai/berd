import { FileError } from "../errors.mjs";
import {
  filterRows,
  hasOptions,
  isComputed,
  newId,
  readText,
  RULES,
  sortRows,
  TITLE,
} from "./shared/index.mjs";

const MOST = 500;
const text = { type: "string" };
const values = {
  type: "object",
  description:
    'By the name of the column, as text: {"Name": "Fix the roof", "Status": "Done", "Due": "2026-12-24", "Tags": "urgent, outside"}. An empty text empties the cell.',
};
/* How agents ask for rows, by the words people use for it. */
const ASKS = {
  is: "is",
  "is not": "isNot",
  contains: "contains",
  "does not contain": "lacks",
  "starts with": "starts",
  "more than": "above",
  "at least": "atLeast",
  "less than": "below",
  "at most": "atMost",
  before: "before",
  after: "after",
  "is empty": "empty",
  "is not empty": "filled",
};

/**
 * Databases for agents. They name columns, options, people and rows as people do, and
 * get rows the same way.
 */
export function databaseTools({ databases }) {
  const columnBy = (columns, name) => {
    const word = String(name).trim().toLowerCase();
    const found =
      columns.find((c) => c.name.toLowerCase() === word) ??
      columns.find((c) => c.id === name);
    if (found) return found;
    throw new FileError(
      `There is no column "${name}". There are: ${columns.map((c) => c.name).join(", ")}`,
    );
  };

  const openFor = async (userId, databaseId) => {
    const { loader } = databases;
    const { file } = await loader.open(userId, databaseId);
    const world = await loader.world(userId, file.id);
    const { columns, rows } = world.databases.get(file.id);
    return {
      file,
      world,
      columns,
      rows,
      find: await loader.finder(userId, world),
    };
  };

  const said = (world, row, column) => {
    const value = world.value(row, column);
    if (typeof value === "number" || typeof value === "boolean") return value;
    return world.text(row, column);
  };

  /** One question of an agent as a rule of a filter. */
  const ruleOf = ({ world, columns, file, find }, where) => {
    const column = columnBy(columns, where.column);
    const kind = world.kindOf(file.id, column);
    const is = ASKS[where.is ?? "is"];
    const fits = is === "is" && !RULES[kind].includes("is") ? "contains" : is;
    if (!RULES[kind].includes(fits))
      throw new FileError(`"${column.name}" cannot be asked "${where.is}"`);
    const rule = { id: newId(), column: column.id, is: fits, value: null };
    if (["empty", "filled"].includes(fits)) return rule;
    const wanted = String(where.value ?? "").trim();
    if (!wanted)
      throw new FileError(`Say what "${column.name}" is compared to`);
    if (["text", "list"].includes(kind)) return { ...rule, value: wanted };
    if (kind === "checkbox")
      return { ...rule, value: /^(true|yes|1)$/i.test(wanted) };
    // What a formula or HQ itself works out is asked like what people fill in.
    const like = { number: "number", date: "date", people: "person" }[kind];
    const read = readText(
      like ? { ...column, type: like } : column,
      wanted,
      find,
    );
    if (!read || read.value === null || read.options)
      throw new FileError(`"${column.name}" has no "${wanted}"`);
    if (kind === "number") return { ...rule, value: read.value };
    return {
      ...rule,
      value: kind === "date" ? read.value.start : [read.value].flat(),
    };
  };

  /**
   * Values as an agent wrote them, as the database keeps them. Options that are not
   * there yet are added first.
   */
  const readValues = (columns, find, list) => {
    const changes = [];
    let known = columns;
    const rows = list.map((said) => {
      const row = { values: {} };
      for (const [name, value] of Object.entries(said ?? {})) {
        const column = columnBy(known, name);
        if (column.id === TITLE) {
          row.title = String(value ?? "");
          continue;
        }
        if (isComputed(column))
          throw new FileError(`HQ works out "${column.name}" itself`);
        const read = readText(
          column,
          Array.isArray(value) ? value.join(", ") : String(value ?? ""),
          find,
        );
        if (!read)
          throw new FileError(`"${value}" does not fit "${column.name}"`);
        row.values[column.id] = read.value;
        for (const option of read.options ?? []) {
          changes.push({ do: "option.add", column: column.id, option });
          known = known.map((c) =>
            c.id === column.id ? { ...c, options: [...c.options, option] } : c,
          );
        }
      }
      return row;
    });
    return { rows, changes };
  };

  const prepared = async (userId, databaseId, list) => {
    const opened = await openFor(userId, databaseId);
    const { rows, changes } = readValues(opened.columns, opened.find, list);
    if (changes.length)
      await databases.changeStructure(userId, opened.file.id, changes);
    return { id: opened.file.id, rows };
  };

  const tool = (name, description, properties, required, run) => ({
    name,
    category: "files",
    alwaysLoaded: false,
    description,
    inputSchema: { type: "object", properties, required },
    run,
  });

  return [
    tool(
      "read_database",
      `Read rows of a database in Files, with its columns. "where" lists what every row has to fit, such as {"column": "Status", "is": "is not", "value": "Done"}. "is" is one of: ${Object.keys(ASKS).join(", ")}. The id of a database comes from search_files.`,
      {
        databaseId: text,
        where: {
          type: "array",
          items: {
            type: "object",
            properties: { column: text, is: text, value: text },
            required: ["column"],
          },
        },
        any: {
          type: "boolean",
          description: "Rows that fit one of them are enough",
        },
        sortBy: text,
        descending: { type: "boolean" },
        skip: { type: "number" },
        limit: { type: "number", description: `100, or up to ${MOST}` },
      },
      ["databaseId"],
      async (
        {
          databaseId,
          where = [],
          any,
          sortBy,
          descending,
          skip = 0,
          limit = 100,
        },
        userId,
      ) => {
        const opened = await openFor(userId, databaseId);
        const { file, world, columns } = opened;
        const filter = {
          id: "asked",
          all: !any,
          of: where.map((w) => ruleOf(opened, w)),
        };
        const today = new Date().toISOString().slice(0, 10);
        const fits = filterRows(filter, world, file.id, { me: userId, today });
        const sorts = sortBy
          ? [
              {
                column: columnBy(columns, sortBy).id,
                down: Boolean(descending),
              },
            ]
          : [];
        const found = sortRows(opened.rows.filter(fits), sorts, world, file.id);
        const from = Math.max(0, Math.trunc(skip));
        const rows = found.slice(
          from,
          from + Math.min(MOST, Math.max(1, Math.trunc(limit))),
        );
        return {
          title: file.title,
          columns: columns.map((c) => ({
            name: c.name,
            type: c.type,
            ...(hasOptions(c) && { options: c.options.map((o) => o.name) }),
          })),
          total: found.length,
          rows: rows.map((row) => ({
            rowId: row.id,
            values: Object.fromEntries(
              columns.map((c) => [c.name, said(world, row, c)]),
            ),
          })),
        };
      },
    ),
    tool(
      "add_rows",
      "Add rows to a database in Files. Read it first to know its columns. An option that a select or a status does not have yet is added.",
      { databaseId: text, rows: { type: "array", items: values } },
      ["databaseId", "rows"],
      async ({ databaseId, rows }, userId) => {
        const ready = await prepared(userId, databaseId, rows);
        return {
          rowIds: await databases.addRows(userId, ready.id, {
            list: ready.rows,
          }),
        };
      },
    ),
    tool(
      "change_rows",
      "Change cells in rows of a database in Files. Only the columns named are changed. The ids of rows come from read_database. A row is also a page: read_file and write_page work on what is written in it.",
      {
        databaseId: text,
        rows: {
          type: "array",
          items: {
            type: "object",
            properties: { rowId: text, values },
            required: ["rowId", "values"],
          },
        },
      },
      ["databaseId", "rows"],
      async ({ databaseId, rows }, userId) => {
        const ready = await prepared(
          userId,
          databaseId,
          rows.map((r) => r.values),
        );
        const changed = await databases.changeRows(
          userId,
          ready.id,
          ready.rows.map((row, i) => ({ ...row, id: rows[i].rowId })),
        );
        return { changed: changed.length };
      },
    ),
  ];
}
