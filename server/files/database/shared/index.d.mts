/* The types of a database. Each module here says what the things are for. */

export type ColumnType =
  | "title"
  | "text"
  | "number"
  | "select"
  | "multi"
  | "status"
  | "date"
  | "person"
  | "checkbox"
  | "link"
  | "email"
  | "phone"
  | "files"
  | "relation"
  | "rollup"
  | "formula"
  | "createdAt"
  | "createdBy"
  | "changedAt"
  | "changedBy"
  | "counter";

export type OptionColor =
  | "gray"
  | "brown"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple"
  | "pink"
  | "red";
export type StatusGroup = "todo" | "doing" | "done";

export interface Option {
  id: string;
  name: string;
  color: OptionColor;
  group?: StatusGroup;
}

export type DateFormat = "short" | "full" | "numbers" | "relative";

/** One column. Which settings it has depends on its type, see columns.mjs. */
export interface Column {
  id: string;
  name: string;
  type: ColumnType;
  hint?: string;
  options?: Option[];
  format?: string;
  decimals?: number | null;
  show?: string;
  of?: number;
  dateFormat?: DateFormat;
  databaseId?: string;
  one?: boolean;
  mirror?: string | null;
  mirrorOf?: string | null;
  relation?: string | null;
  column?: string | null;
  formula?: string;
  prefix?: string;
}
export type NewColumn = Partial<Column> & { type: ColumnType };
export type RemovedColumn = Column & { at: number };

export interface DateValue {
  start: string;
  end?: string;
}
/** What is kept in one cell. */
export type CellValue = string | number | boolean | string[] | DateValue | null;
export type Values = Record<string, CellValue>;

/** What a formula or a rollup can give. */
export type Result =
  | string
  | number
  | boolean
  | DateValue
  | { person: string }
  | { row: string; in?: string }
  | { problem: string }
  | Result[]
  | null;

export type Kind =
  | "text"
  | "number"
  | "date"
  | "checkbox"
  | "option"
  | "options"
  | "people"
  | "files"
  | "rows"
  | "list";

export interface Rule {
  id: string;
  column: string;
  is: string;
  value: string | number | boolean | string[] | null;
}
export interface Filter {
  id: string;
  all: boolean;
  of: (Rule | Filter)[];
}
export interface Sort {
  column: string;
  down: boolean;
}

export type ViewType =
  | "table"
  | "board"
  | "list"
  | "gallery"
  | "calendar"
  | "timeline";
export type GroupBy = "group" | "day" | "week" | "month" | "year";
export interface Group {
  column: string;
  by?: GroupBy;
  hideEmpty?: boolean;
  hidden: string[];
}
export interface ColumnLook {
  hidden?: boolean;
  width?: number;
  total?: string;
}
export type OpensIn = "side" | "center" | "page";
export type Zoom = "week" | "month" | "quarter" | "year";
export interface View {
  id: string;
  name: string;
  type: ViewType;
  place: string | null;
  filter: Filter | null;
  sorts: Sort[];
  group: Group | null;
  columns: Record<string, ColumnLook>;
  order: string[] | null;
  wrap: boolean;
  size: "small" | "medium" | "large";
  cover: string | null;
  date: string | null;
  zoom: Zoom;
  open: OpensIn;
  template: string | null;
}
export type NewView = Partial<View> & { type: ViewType };

export interface DatabaseProps {
  columns: Column[];
  removed: RemovedColumn[];
  views: View[];
  next: number;
}

/** One change to the columns or views, see structure.mjs. The last two only the server
    can carry out, because they touch every row or another database. */
export type Change =
  | {
      do: "column.add";
      column: NewColumn;
      before?: string | null;
      view?: string;
    }
  | { do: "column.change"; id: string; set: Partial<Column> }
  | { do: "column.put"; column: Column }
  | { do: "column.move"; id: string; before: string | null; view?: string }
  | { do: "column.remove"; id: string }
  | { do: "column.restore"; id: string }
  | { do: "option.add"; column: string; option: Partial<Option> }
  | { do: "option.change"; column: string; id: string; set: Partial<Option> }
  | { do: "option.move"; column: string; id: string; before: string | null }
  | { do: "option.remove"; column: string; id: string }
  | { do: "view.add"; view: NewView; before?: string | null }
  | { do: "view.change"; id: string; set: Partial<View> }
  | {
      do: "view.column";
      id: string;
      column: string;
      set: { [K in keyof ColumnLook]: ColumnLook[K] | null };
    }
  | { do: "view.move"; id: string; before: string | null }
  | { do: "view.remove"; id: string }
  | { do: "column.type"; id: string; to: NewColumn }
  | { do: "column.both"; id: string; name: string };

/** What databases need to know of a row. Every file has this. */
export interface RowLike {
  id: string;
  title: string;
  parentId: string | null;
  position: number;
  props: Record<string, unknown> | null;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface Names {
  person: (id: string) => string;
  file: (id: string) => string;
  locale?: string;
  today?: string;
}
export interface Find {
  person: (name: string) => string | null;
  row: (databaseId: string, name: string) => string | null;
  dayFirst?: boolean;
  today?: string;
}

export interface World<R extends RowLike = RowLike> {
  names: Names;
  now: string;
  databases: Map<string, { columns: Column[]; rows: R[] }>;
  rowsById: (databaseId: string) => Map<string, R>;
  columnOf: (databaseId: string, id: string) => Column | undefined;
  ranOut: () => boolean;
  value: (row: R, column: Column) => CellValue | Result;
  seen: (row: R, column: Column) => Result;
  text: (row: R, column: Column) => string;
  formatOf: (
    databaseId: string,
    column: Column,
  ) => Pick<Column, "format" | "decimals">;
  kindOf: (databaseId: string, column: Column) => Kind;
}

// columns.mjs
export declare const TITLE: "title";
export declare const COLUMN_TYPES: ColumnType[];
export declare const OPTION_COLORS: OptionColor[];
export declare const STATUS_GROUPS: StatusGroup[];
export declare const NUMBER_FORMATS: string[];
export declare const DATE_FORMATS: DateFormat[];
export declare const newId: () => string;
export declare const isComputed: (column: Pick<Column, "type">) => boolean;
export declare const hasOptions: (column: Pick<Column, "type">) => boolean;
export declare const nextColor: (options: Option[]) => OptionColor;
export declare const startingStatuses: () => Option[];
export declare function cleanColumn(input: NewColumn): Column;
export declare function cleanOption(
  input: Partial<Option>,
  used?: Option[],
): Option;
export declare function freeName(
  columns: Column[],
  name: string,
  ownId?: string,
): string;

// dates.mjs
export type DateUnit =
  | "years"
  | "quarters"
  | "months"
  | "weeks"
  | "days"
  | "hours"
  | "minutes";
export declare const isDay: (text: unknown) => boolean;
export declare const isTime: (text: unknown) => boolean;
export declare const dayText: (date: Date) => string;
export declare function asDate(text: string): Date;
export declare const dayOf: (text: string) => string;
export declare function addTo(text: string, n: number, unit: DateUnit): string;
export declare const addDays: (day: string, n: number) => string;
export declare const daysBetween: (from: string, to: string) => number;
export declare function startOf(
  day: string,
  unit: "day" | "week" | "month" | "quarter" | "year",
  weekStart?: number,
): string;
export declare function cleanDate(value: unknown): DateValue | null;
export declare const shiftDate: (value: DateValue, days: number) => DateValue;
export declare function guessDayFirst(
  texts: string[],
  otherwise?: boolean,
): boolean;
export declare function readClock(text: string): [number, number] | null;
export declare function atClock(day: string, clock: [number, number]): string;
export declare function readDate(
  text: string,
  how?: { dayFirst?: boolean; today?: string },
): DateValue | null;
export declare function dateText(
  value: DateValue | null | undefined,
  how?: {
    format?: DateFormat;
    locale?: string;
    today?: string;
    clock?: boolean;
  },
): string;

// numbers.mjs and text.mjs
export declare function numberText(
  value: number,
  look?: { format?: string; decimals?: number | null },
  locale?: string,
): string;
export declare function readNumber(text: string | number): number | null;
export declare const readCheck: (text: string) => boolean | null;
export declare const joinNames: (names: string[]) => string;
export declare function splitNames(text: string): string[];
export declare function valueText(
  column: Column,
  value: unknown,
  names: Names,
): string;
export declare function resultText(
  value: unknown,
  names: Names,
  column?: Partial<Column>,
): string;
export declare function readText(
  column: Column,
  text: string,
  find: Find,
): { value: CellValue; options?: Option[] } | null;

// values.mjs
export declare const ME: "me";
export declare const TODAY: "today";
/** The name of a row as it is kept. */
export declare function cleanTitle(title: unknown): string;
export declare function cleanValue(column: Column, value: unknown): CellValue;
export declare function wrongValue(
  column: Column,
  value: unknown,
): string | null;
export declare function fillIn(
  columns: Column[],
  values: Values | undefined,
  who: { me: string; today: string },
): Values;
export declare const isEmpty: (value: unknown) => boolean;

// filter.mjs
export interface Looking {
  me: string;
  today: string;
  weekStart?: number;
}
export declare const RULES: Record<Kind, string[]>;
export declare const DAYS: string[];
export declare const SPANS: string[];
export declare const MAX_DEPTH: number;
export declare const isGroup: (part: Rule | Filter) => part is Filter;
export declare const isComplete: (rule: Rule) => boolean;
export declare const isAbout: (rule: Rule, kind: Kind) => boolean;
export declare function cleanFilter(
  input: unknown,
  columns: Column[],
): Filter | null;
export declare function filterRows<R extends RowLike>(
  filter: Filter | null,
  world: World<R>,
  databaseId: string,
  about: Looking,
): (row: R) => boolean;
export declare function valuesToFit(
  filter: Filter | null,
  columns: Column[],
  about: { me: string; today: string },
): Values;

// order.mjs
export interface RowGroup<R> {
  key: string;
  rows: R[];
}
export declare const NOTHING: "";
export declare const DATE_GROUPS: GroupBy[];
export declare const canGroupBy: (column: Column) => boolean;
export declare function sortRows<R extends RowLike>(
  rows: R[],
  sorts: Sort[] | null,
  world: World<R>,
  databaseId: string,
): R[];
export declare function groupRows<R extends RowLike>(
  rows: R[],
  group: Pick<Group, "column" | "by">,
  world: World<R>,
  databaseId: string,
  weekStart?: number,
): RowGroup<R>[] | null;
export declare function valueInGroup(
  column: Column,
  key: string,
  now: unknown,
  from?: string,
  by?: GroupBy,
): CellValue | undefined;

// totals.mjs
export declare const totalsFor: (kind: Kind) => string[];
export declare const rollupsFor: (kind: Kind) => string[];
export declare function totalOf(values: Result[], show: string): Result;
export declare function totalText(
  value: Result,
  show: string,
  column: Partial<Column>,
  names: Names,
): string;

// views.mjs
export declare const VIEW_TYPES: ViewType[];
export declare const ZOOMS: Zoom[];
export declare function cleanView(input: NewView, columns: Column[]): View;
export declare function orderedColumns(
  columns: Column[],
  view?: View,
): Column[];
export declare const isShown: (view: View, column: Column) => boolean;
export declare const shownColumns: (columns: Column[], view: View) => Column[];

// structure.mjs
export declare function startingProps(type?: ViewType): DatabaseProps;
export declare function readProps(stored: unknown): DatabaseProps;
export declare function applyChange(
  props: DatabaseProps,
  change: Change,
): DatabaseProps;
export declare function undoOf(props: DatabaseProps, change: Change): Change[];
export declare function withoutOthers(
  changes: Change[],
  left: DatabaseProps,
  now: DatabaseProps,
): Change[];

// world.mjs and convert.mjs
export declare function createWorld<R extends RowLike>(about: {
  databases: Map<string, { columns: Column[]; rows: R[] }>;
  people: (id: string) => string;
  files: (id: string) => string;
  locale?: string;
  now?: string;
  allowance?: number;
}): World<R>;
export declare function convertColumn<R extends RowLike>(
  column: Column,
  to: NewColumn,
  rows: R[],
  world: World<R>,
  find: Find,
): { column: Column; values: Map<string, CellValue>; lost: string[] };

// csv.mjs and table.mjs
export declare function readCsv(text: string, separator?: string): string[][];
export declare const writeCsv: (
  rows: unknown[][],
  how?: { separator?: string; safe?: boolean },
) => string;
export interface PlannedColumn {
  name: string;
  type: ColumnType;
  format?: string;
  dayFirst?: boolean;
}
export declare function planImport(
  rows: string[][],
  how?: { names?: boolean; dayFirst?: boolean },
): { columns: PlannedColumn[]; body: string[][] };
export declare function toMarkdown<R extends RowLike>(
  columns: Column[],
  rows: R[],
  world: World<R>,
): string;

// formula/
export interface FormulaFunction {
  takes: [number, number];
  gives: string;
  example?: string;
}
export declare const FUNCTIONS: Record<string, FormulaFunction>;
export declare const SPECIAL: Record<string, FormulaFunction>;
export declare class FormulaError extends Error {
  at: number;
}
export declare const toKept: (text: string, columns: Column[]) => string;
export declare const toShown: (kept: string, columns: Column[]) => string;
export declare function treeOf(text: string): { problem?: string; at?: number };
export declare function compareValues(a: unknown, b: unknown): number;
