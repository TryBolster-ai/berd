import type { ColumnDeed, GoingBack } from "../../database/api";
import { TYPES } from "../../database/ui/icons";
import { listOf } from "../people";

/* What happens when all of a database goes back to an earlier moment, in words. */

const many = (count: number, one: string, more = `${one}s`) =>
  `${count.toLocaleString()} ${count === 1 ? one : more}`;
const quoted = (names: string[]) => names.map((name) => `“${name}”`);

/** How much of a database is or was put back, the same in the entry of the history. */
export interface Counts {
  rows: number;
  columns: ColumnDeed[];
  /** Names of columns with other settings. */
  settings: string[];
  columnOrder: boolean;
  views: number;
}

const nameOf = (deed: ColumnDeed) =>
  deed.did === "renamed" ? deed.to : deed.name;

/** "12 rows and 1 column" */
export function howMuch({
  rows,
  columns,
  settings,
  columnOrder,
  views,
}: Counts) {
  // One that got another name and another type is one column.
  const names = new Set([...columns.map(nameOf), ...settings]);
  const parts = [
    ...(rows > 0 ? [many(rows, "row")] : []),
    ...(names.size > 0 ? [many(names.size, "column")] : []),
    ...(columnOrder && names.size === 0 ? ["the order of the columns"] : []),
    ...(views > 0 ? [many(views, "view")] : []),
  ];
  // Rows and templates that only this one person cannot see are not counted.
  return listOf(parts) || "nothing you can see";
}

/** The same for what has not happened yet. */
export const countsOf = (going: GoingBack): Counts => {
  const { changed, back, gone, away, placed } = going.rows;
  return {
    ...going,
    rows: [changed, back, gone, away].reduce(
      (all, { count }) => all + count,
      placed + going.templates,
    ),
  };
};

/** "Roof, Shed, Barn and 9 more" */
const named = ({ count, names }: { count: number; names: string[] }) => {
  const some = names.map((name) => name || "Untitled");
  const left = count - some.length;
  return listOf(left > 0 ? [...some, `${left.toLocaleString()} more`] : some);
};

const columnSaid = (deed: ColumnDeed) => {
  switch (deed.did) {
    case "added":
      return `The column “${deed.name}” comes back, with what was in it`;
    case "removed":
      return `The column “${deed.name}” goes to the deleted columns, with what is in it`;
    case "renamed":
      return `The column “${deed.from}” is called “${deed.to}” again`;
    case "type":
      return `The column “${deed.name}” is of the type ${TYPES[deed.to].name} again`;
  }
};

export interface Line {
  text: string;
  /** Which rows, for a line about rows. */
  names?: string;
}

/** What changes, one line for each kind of it. */
export function changesSaid(going: GoingBack): Line[] {
  const { rows, templates, columns, settings, columnOrder, views } = going;
  const about = (
    some: GoingBack["rows"]["back"],
    one: string,
    more: string,
  ): Line[] =>
    some.count === 0
      ? []
      : [
          {
            text: `${many(some.count, "row")} ${some.count === 1 ? one : more}`,
            names: named(some),
          },
        ];
  return [
    ...about(rows.changed, "says what it said then", "say what they said then"),
    ...about(rows.back, "comes back", "come back"),
    ...about(
      rows.gone,
      "that was not here then goes to the trash",
      "that were not here then go to the trash",
    ),
    ...about(
      rows.away,
      "goes back to where it was",
      "go back to where they were",
    ),
    ...(rows.placed > 0
      ? [{ text: `${many(rows.placed, "row")} back in the old order` }]
      : []),
    ...(templates > 0
      ? [{ text: `${many(templates, "template")} as before` }]
      : []),
    ...columns.map((deed) => ({ text: columnSaid(deed) })),
    ...(settings.length > 0
      ? [
          {
            text: `The options and settings of ${listOf(quoted(settings))} are as they were`,
          },
        ]
      : []),
    ...(columnOrder ? [{ text: "The columns are in the old order" }] : []),
    ...(views > 0 ? [{ text: `${many(views, "view")} as before` }] : []),
  ];
}

/** What cannot go back, and why. Nobody should find out later. */
export function staysSaid({
  stays: { readOnly, moved, lost, columns, alone },
}: GoingBack): string[] {
  const is = (count: number, one: string, more: string) =>
    count === 1 ? one : more;
  return [
    ...(lost > 0
      ? [
          `${many(lost, "row")} ${is(lost, "was", "were")} deleted forever and cannot come back`,
        ]
      : []),
    ...(readOnly > 0
      ? [
          `${many(readOnly, "row")} ${is(readOnly, "stays as it is", "stay as they are")}, because you can only look at ${is(readOnly, "it", "them")}`,
        ]
      : []),
    ...(moved > 0
      ? [
          `${many(moved, "row")} ${is(moved, "stays", "stay")} where ${is(moved, "it is", "they are")} now, because moving ${is(moved, "it", "them")} back would change who can open ${is(moved, "it", "them")}`,
        ]
      : []),
    ...(columns.length > 0
      ? [
          `${listOf(quoted(columns))} ${is(columns.length, "stays as it is", "stay as they are")}: the other database ${is(columns.length, "it shows", "they show")} in is not yours to change`,
        ]
      : []),
    ...(alone.length > 0
      ? [
          `${listOf(quoted(alone))} ${is(alone.length, "comes", "come")} back here, but not in the database on the other side, which is not yours to change`,
        ]
      : []),
  ];
}
