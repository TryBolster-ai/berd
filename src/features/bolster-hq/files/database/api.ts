import { callHqServer } from "../../platform/bridge";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { dated } from "../freshness";
import type { HqFile } from "../types";
import type { Change, ColumnType, Values } from "./model";

/** What changes in one row. Whatever is not named stays as it is. */
export interface RowEdit {
  id: string;
  title?: string;
  icon?: string | null;
  position?: number;
  /** By column. Null empties a cell. */
  values?: Values;
}

export type NewRow = Omit<RowEdit, "id">;

export interface NewRows {
  rows: NewRow[];
  /** The template they start from. */
  template?: string | null;
  /** Makes templates instead of rows. */
  asTemplate?: boolean;
  /** Which day it is here. */
  today: string;
  /** Says that it is the same request again after the connection broke, so that the
      rows are made once. */
  key?: string;
}

/** What was left out of a column that got another type, because not everyone who can open
    the database may see it: names in its cells, and rows whose words became no option. */
export interface LeftOut {
  names: number;
  rows: number;
}

export type ColumnDeed =
  | { did: "added" | "removed"; name: string }
  | { did: "renamed"; from: string; to: string }
  | { did: "type"; name: string; from: ColumnType; to: ColumnType };

/** An entry of the history that all of a database can go back to before, and the state of
    the database for which that was decided. */
export interface Moment {
  eventId: string;
  state: string;
}

interface SomeRows {
  count: number;
  /** Of the first few. */
  names: string[];
}

/** What would change if all of a database went back to before an entry. */
export interface GoingBack {
  state: string;
  /** Everything is as it was then already. */
  isEmpty: boolean;
  rows: {
    changed: SomeRows;
    /** They are in the trash, or moved elsewhere. */
    back: SomeRows;
    /** They were made since and go to the trash. */
    gone: SomeRows;
    /** They were moved here since and go back to where they were. */
    away: SomeRows;
    /** How many are only in another order. */
    placed: number;
  };
  templates: number;
  columns: ColumnDeed[];
  /** The names of columns with other settings or options. */
  settings: string[];
  columnOrder: boolean;
  views: number;
  /** What does not go back. */
  stays: {
    /** Rows that this person may only look at. */
    readOnly: number;
    /** Rows that other people would see where they were. */
    moved: number;
    /** Rows that were deleted forever. */
    lost: number;
    /** Columns that also show in a database this person cannot change. */
    columns: string[];
    /** Columns that come back in this database only. */
    alone: string[];
  };
}

const call = <T>(method: string, id: string, path: string, body: unknown) =>
  callHqServer<T>(
    method,
    `/api/v1/files/${encodeURIComponent(id)}/database${path}`,
    body,
    useBolsterHqStore.getState().controlPlaneUrl,
  );

const files = (answer: Promise<{ files: HqFile[] }>) =>
  dated(answer.then((a) => a.files));

/** The server's part of a database. Each answers with the files that changed. */
export const databaseApi = {
  change: (id: string, changes: Change[]) =>
    files(call("POST", id, "", { changes })),
  addRows: (id: string, input: NewRows) =>
    files(call("POST", id, "/rows", input)),
  changeRows: (id: string, rows: RowEdit[]) =>
    files(call("PATCH", id, "/rows", { rows })),
  duplicate: (id: string, ids: string[], key: string) =>
    files(call("POST", id, "/duplicate", { ids, key })),
  trash: (id: string, ids: string[], back = false) =>
    call<unknown>("POST", id, "/trash", { ids, back }),
  convert: (id: string, change: Change) =>
    call<{ leftOut: LeftOut }>("POST", id, "", { changes: [change] }),
  lookBack: (id: string, eventId: string) =>
    call<GoingBack>("POST", id, "/before", { eventId }),
  /** @returns the way back again */
  putBack: (id: string, to: Moment & { key: string }) =>
    call<Moment>("POST", id, "/back", to),
};
