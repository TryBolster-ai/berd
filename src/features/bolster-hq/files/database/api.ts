import { callHqServer } from "../../platform/bridge";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { dated } from "../freshness";
import type { HqFile } from "../types";
import type { Change, Values } from "./model";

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
};
