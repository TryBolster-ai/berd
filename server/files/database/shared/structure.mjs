import {
  cleanColumn,
  cleanOption,
  freeName,
  hasOptions,
  startingStatuses,
  TITLE,
} from "./columns.mjs";
import { cleanLook, cleanView, orderedColumns } from "./views.mjs";

/* The columns and views of a database, and every way to change them.

   A change says only what is different: "call this column Price", never "these are all
   the columns". The server carries changes out one after the other on what is there
   by then, so two people who change different things at once both keep their change.
   The browser does the same to show a change at once. */

const MAX_COLUMNS = 200;
const MAX_VIEWS = 100;
/** Deleted columns that can be brought back, with what was in them. */
const MAX_REMOVED = 30;

const title = () => ({ id: TITLE, name: "Name", type: "title" });

/** What a new database has. The ids are always the same, because a database without
    settings yet has to look the same to everyone. */
export function startingProps(type = "table") {
  const status = {
    id: "status",
    name: "Status",
    type: "status",
    options: startingStatuses(),
  };
  const date = { id: "date", name: "Date", type: "date" };
  const tags = { id: "tags", name: "Tags", type: "multi", options: [] };
  const more = {
    board: [status],
    calendar: [date, tags],
    timeline: [{ ...date, name: "Dates" }, status],
  }[type] ?? [tags];
  const columns = [title(), ...more].map(cleanColumn);
  return {
    columns,
    removed: [],
    views: [cleanView({ id: "first", type }, columns)],
    next: 1,
  };
}

/** The settings of a database, whatever is kept. */
export function readProps(stored) {
  if (!stored?.columns?.length || !stored.views?.length) return startingProps();
  return { removed: [], next: 1, ...stored };
}

const find = (list, id, what) => {
  const at = list.findIndex((x) => x.id === id);
  if (at < 0) throw new Error(`Someone deleted that ${what}`);
  return at;
};
const swapAt = (list, at, item) => list.map((x, i) => (i === at ? item : x));
const without = (list, id) => list.filter((x) => x.id !== id);
/** Puts something before another, or at the end when there is none. */
const placed = (list, item, before) => {
  const rest = without(list, item.id);
  const at = before ? rest.findIndex((x) => x.id === before) : -1;
  return at < 0 ? [...rest, item] : rest.toSpliced(at, 0, item);
};

const editColumn = (props, id, work) => {
  const at = find(props.columns, id, "column");
  const column = props.columns[at];
  return {
    ...props,
    columns: swapAt(
      props.columns,
      at,
      cleanColumn({ ...column, ...work(column) }),
    ),
  };
};
const editOptions = (props, id, work) =>
  editColumn(props, id, (column) => {
    if (!hasOptions(column))
      throw new Error("That column has no options any more");
    return { options: work(column.options) };
  });
const editView = (props, id, work) => {
  const at = find(props.views, id, "view");
  const view = props.views[at];
  return {
    ...props,
    views: swapAt(
      props.views,
      at,
      cleanView({ ...view, ...work(view), id: view.id }, props.columns),
    ),
  };
};

const CHANGES = {
  "column.add"(props, { column, before, view }) {
    if (props.columns.length >= MAX_COLUMNS)
      throw new Error(`A database has at most ${MAX_COLUMNS} columns`);
    if (column?.type === "title") throw new Error("There is a name already");
    if (props.columns.some((c) => c.id === column?.id)) return props;
    const made = cleanColumn(column);
    made.name = freeName(props.columns, made.name);
    const next = { ...props, columns: placed(props.columns, made, before) };
    return view
      ? CHANGES["column.move"](next, { id: made.id, before, view })
      : next;
  },
  "column.change"(props, { id, set = {} }) {
    const { id: _id, type: _type, options: _options, ...rest } = set;
    if (rest.name !== undefined)
      rest.name = freeName(
        props.columns,
        String(rest.name).trim() || "Untitled",
        id,
      );
    return editColumn(props, id, () => rest);
  },
  /** Another type, with the settings and options worked out by convert.mjs. A view
      that cannot use it any more, such as a calendar that went by it, lets go of it. */
  "column.put"(props, { column }) {
    if (column?.id === TITLE) throw new Error("The name stays a name");
    const at = find(props.columns, column?.id, "column");
    const columns = swapAt(props.columns, at, cleanColumn(column));
    return {
      ...props,
      columns,
      views: props.views.map((v) => cleanView(v, columns)),
    };
  },
  /** In one view, or without `view` for the database and its rows' pages. */
  "column.move"(props, { id, before, view }) {
    const column = props.columns[find(props.columns, id, "column")];
    if (id === TITLE) return props;
    if (!view)
      return {
        ...props,
        columns: withTitle(placed(props.columns, column, before)),
      };
    return editView(props, view, (v) => ({
      order: placed(orderedColumns(props.columns, v), column, before).map(
        (c) => c.id,
      ),
    }));
  },
  "column.remove"(props, { id }) {
    if (id === TITLE) throw new Error("Every row needs a name");
    const at = find(props.columns, id, "column");
    const columns = without(props.columns, id);
    return {
      ...props,
      columns,
      removed: [
        { ...props.columns[at], at },
        ...without(props.removed, id),
      ].slice(0, MAX_REMOVED),
      views: props.views.map((v) => cleanView(v, columns)),
    };
  },
  /** What was in it is still in the rows. */
  "column.restore"(props, { id }) {
    const found = props.removed.find((c) => c.id === id);
    if (!found) throw new Error("That column can no longer be brought back");
    const { at, ...column } = found;
    return {
      ...props,
      columns: props.columns.toSpliced(at, 0, {
        ...column,
        name: freeName(props.columns, column.name),
      }),
      removed: without(props.removed, id),
    };
  },

  "option.add": (props, { column, option }) =>
    editOptions(props, column, (options) => {
      const made = cleanOption(option, options);
      // Two people may think of the same one at once. Each value names its option by
      // id, so both stay.
      return options.some((o) => o.id === made.id)
        ? options
        : [...options, made];
    }),
  "option.change": (props, { column, id, set = {} }) =>
    editOptions(props, column, (options) => {
      const at = find(options, id, "option");
      return swapAt(
        options,
        at,
        cleanOption({ ...options[at], ...set, id }, options),
      );
    }),
  "option.move": (props, { column, id, before }) =>
    editOptions(props, column, (options) =>
      placed(options, options[find(options, id, "option")], before),
    ),
  /** Cells that have it are empty from then on, see cleanValue. */
  "option.remove": (props, { column, id }) =>
    editOptions(props, column, (options) => {
      if (options.length === 1 && options[0].group)
        throw new Error("A status needs at least one option");
      return without(options, id);
    }),

  "view.add"(props, { view, before }) {
    if (props.views.length >= MAX_VIEWS)
      throw new Error(`A database has at most ${MAX_VIEWS} views`);
    const made = cleanView(view, props.columns);
    return { ...props, views: placed(props.views, made, before) };
  },
  "view.change": (props, { id, set }) => editView(props, id, () => set ?? {}),
  /** What a view says about one column, so that two people can set the width of two
      columns at once. Null takes a setting away. */
  "view.column": (props, { id, column, set = {} }) =>
    editView(props, id, (view) => ({
      columns: {
        ...view.columns,
        [column]: cleanLook(
          Object.fromEntries(
            Object.entries({ ...view.columns[column], ...set }).filter(
              ([, v]) => v !== null,
            ),
          ),
        ),
      },
    })),
  "view.move": (props, { id, before }) => ({
    ...props,
    views: placed(
      props.views,
      props.views[find(props.views, id, "view")],
      before,
    ),
  }),
  "view.remove"(props, { id }) {
    const view = props.views[find(props.views, id, "view")];
    const left = without(props.views, id);
    if (!view.place && !left.some((v) => !v.place))
      throw new Error("A database needs at least one view");
    return { ...props, views: left };
  },
};

/** The name stays in front, whatever is put before it. */
const withTitle = (columns) => [
  ...columns.filter((c) => c.id === TITLE),
  ...columns.filter((c) => c.id !== TITLE),
];

/**
 * The columns and views as they were at another moment. Columns that came since are among
 * the removed ones, with what is in them, so that each can be brought back by itself.
 *
 * A view that came since is gone, except in a page that shows this database: that one
 * belongs to the page, and whoever set it up there would find it changed.
 *
 * @param then the columns and views of that moment
 * @param wanted those of the columns that can come back, and those that have to stay
 */
export function returnTo(props, then, wanted = then.columns) {
  const columns = withTitle(wanted);
  const has = (list, id) => list.some((x) => x.id === id);
  const isWhole = then.columns.every((c) =>
    columns.some((x) => x.id === c.id && x.type === c.type),
  );
  /* A view that needs a column finds itself one, so one that had none would be set up
     otherwise than it was. */
  const fitted = (v) => (isWhole ? v : cleanView(v, columns));
  const gone = props.columns.flatMap((c, at) =>
    has(columns, c.id) ? [] : [{ ...c, at }],
  );
  const inPages = props.views.filter((v) => v.place && !has(then.views, v.id));
  return {
    ...props,
    columns,
    removed: [
      ...gone,
      ...props.removed.filter((c) => !has(columns, c.id)),
    ].slice(0, MAX_REMOVED),
    views: [
      ...then.views.map(fitted),
      ...inPages.map((v) => cleanView(v, columns)),
    ],
  };
}

/** The settings after one change. Throws in words for people when it cannot be. */
export function applyChange(props, change) {
  const work = Object.hasOwn(CHANGES, change?.do ?? "") && CHANGES[change.do];
  if (!work) throw new Error("HQ does not know that change");
  const next = work(props, change);
  return next.columns[0]?.id === TITLE
    ? next
    : { ...next, columns: withTitle(next.columns) };
}
