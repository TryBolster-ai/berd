import { hasOptions, line, newId, TITLE } from "./columns.mjs";
import { cleanFilter } from "./filter.mjs";
import { canGroupBy, DATE_GROUPS } from "./order.mjs";
import { totalsFor } from "./totals.mjs";

/* How the rows are shown. Everything in a view is for everyone who sees it. What one
   person tries out stays with them until they save it, see the browser's
   database/store/mine.ts. */

export const VIEW_TYPES = [
  "table",
  "board",
  "list",
  "gallery",
  "calendar",
  "timeline",
];
export const ZOOMS = ["week", "month", "quarter", "year"];
export const CARD_SIZES = ["small", "medium", "large"];
export const OPENS_IN = ["side", "center", "page"];

const NARROWEST = 60;
const WIDEST = 1_200;
const TOTALS = new Set(["number", "date", "checkbox"].flatMap(totalsFor));

const oneOf = (list, value, otherwise) =>
  list.includes(value) ? value : otherwise;

export const cleanSorts = (list, columns) => {
  const out = [];
  for (const s of Array.isArray(list) ? list.slice(0, 20) : [])
    if (
      columns.some((c) => c.id === s?.column) &&
      !out.some((o) => o.column === s.column)
    )
      out.push({ column: s.column, down: Boolean(s.down) });
  return out;
};

const cleanGroup = (group, columns) => {
  const column = columns.find((c) => c.id === group?.column);
  if (!column || !canGroupBy(column)) return null;
  const by =
    column.type === "status"
      ? oneOf(["group"], group.by, null)
      : oneOf(DATE_GROUPS, group.by, null);
  return {
    column: column.id,
    ...(by && { by }),
    ...(group.hideEmpty && { hideEmpty: true }),
    hidden: (Array.isArray(group.hidden) ? group.hidden : [])
      .filter((k) => typeof k === "string")
      .slice(0, 1_000),
  };
};

/** What one view says about one column. */
export function cleanLook(look) {
  const width = Math.round(Number(look?.width));
  return {
    ...(typeof look?.hidden === "boolean" && { hidden: look.hidden }),
    ...(width > 0 && { width: Math.min(WIDEST, Math.max(NARROWEST, width)) }),
    ...(TOTALS.has(look?.total) && { total: look.total }),
  };
}

const isDated = (c) => c.type === "date";

/** A view as it is kept. Columns that are gone are taken out of it. */
export function cleanView(input, columns) {
  const type = input?.type;
  if (!VIEW_TYPES.includes(type))
    throw new Error("HQ does not know that kind of view");
  const known = (id) => columns.some((c) => c.id === id);
  const looks = Object.fromEntries(
    Object.entries(input.columns ?? {})
      .filter(([id]) => known(id))
      .map(([id, look]) => [id, cleanLook(look)])
      .filter(([, look]) => Object.keys(look).length > 0),
  );
  const dated = columns.find((c) => c.id === input.date && dateLike(c));
  return {
    id: line(input.id, 40) || newId(),
    name: line(input.name, 100),
    type,
    /** The block of a page this view belongs to. Null for the database itself. */
    place: line(input.place, 60) || null,
    filter: cleanFilter(input.filter, columns),
    sorts: cleanSorts(input.sorts, columns),
    group:
      cleanGroup(input.group, columns) ??
      // A board is made of groups.
      (type === "board" ? groupToStartWith(columns) : null),
    columns: looks,
    order: Array.isArray(input.order) ? input.order.filter(known) : null,
    wrap: Boolean(input.wrap),
    size: oneOf(CARD_SIZES, input.size, "medium"),
    /** What a card shows on top: "cover", "page" for the start of its text, or a
        column with files. */
    cover:
      ["cover", "page"].includes(input.cover) || known(input.cover)
        ? input.cover
        : null,
    date: dated?.id ?? columns.find(isDated)?.id ?? null,
    zoom: oneOf(ZOOMS, input.zoom, "month"),
    open: oneOf(
      OPENS_IN,
      input.open,
      type === "gallery" || type === "calendar" ? "center" : "side",
    ),
    /** The template new rows start from. */
    template: line(input.template, 80) || null,
  };
}

const dateLike = (c) => ["date", "createdAt", "changedAt"].includes(c.type);

const groupToStartWith = (columns) => {
  const column =
    columns.find((c) => c.type === "status") ??
    columns.find((c) => c.type === "select") ??
    columns.find((c) => c.type === "person" || hasOptions(c));
  return column ? { column: column.id, hidden: [] } : null;
};

/** The columns in the order of a view. New ones come at its end. */
export function orderedColumns(columns, view) {
  if (!view?.order) return columns;
  const rank = new Map(view.order.map((id, i) => [id, i]));
  const at = (c) =>
    c.id === TITLE
      ? -1
      : (rank.get(c.id) ?? columns.length + columns.indexOf(c));
  return [...columns].sort((a, b) => at(a) - at(b));
}

/** A table shows every column until someone hides it. On cards there is only the
    name until someone asks for more. */
export const isShown = (view, column) =>
  column.id === TITLE ||
  !(view.columns[column.id]?.hidden ?? view.type !== "table");

export const shownColumns = (columns, view) =>
  orderedColumns(columns, view).filter((c) => isShown(view, c));
