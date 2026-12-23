import { create } from "zustand";
import type { HqFile } from "../../types";
import type { RowEdit } from "../api";
import { applyChange, type Change, type DatabaseProps } from "../model";
import { realId, realValues } from "./ids";

/* Changes that are on their way to the server. They are laid over what the server
   said last, so that the screen shows them at once, and what others do meanwhile
   shows too. When the server has one, it is taken away here. */

export interface Pending {
  key: number;
  databaseId: string;
  changes?: Change[];
  edits?: RowEdit[];
  /** Rows that do not exist on the server yet. */
  made?: HqFile[];
  /** Rows that are being deleted. */
  gone?: string[];
}

interface PendingState {
  steps: Pending[];
  /** HQ cannot be reached. What is here is sent again when it can. */
  cutOff: boolean;
}

export const usePending = create<PendingState>(() => ({
  steps: [],
  cutOff: false,
}));

let lastKey = 0;
export function addPending(step: Omit<Pending, "key">) {
  lastKey += 1;
  const key = lastKey;
  usePending.setState((s) => ({ steps: [...s.steps, { ...step, key }] }));
  return () =>
    usePending.setState((s) => ({
      steps: s.steps.filter((p) => p.key !== key),
    }));
}

/* What the server does not have yet is only in this tab, so closing the tab asks
   first. That goes for a cell too that someone is just typing in. Leaving its field is
   what saves it, and closing the tab does not leave it, so those words were gone. */
window.addEventListener("beforeunload", (e) => {
  const typing = document.activeElement;
  if (typing instanceof HTMLElement && typing.closest('[class*="b-db-"]'))
    typing.blur();
  if (usePending.getState().steps.length > 0) e.preventDefault();
});

/** The columns and views with the changes in them. One the server will refuse is left
    out here too. */
export function propsWith(props: DatabaseProps, changes: Change[]) {
  let now = props;
  for (const change of changes)
    try {
      now = applyChange(now, change);
    } catch {
      // Someone deleted what it was about, or only the server can do it.
    }
  return now;
}

/** One row after an edit. */
export function editRow(row: HqFile, edit: RowEdit): HqFile {
  const { values, id: _id, ...rest } = edit;
  if (!values) return { ...row, ...rest };
  const had = row.props?.values as Record<string, unknown> | undefined;
  return {
    ...row,
    ...rest,
    props: { ...row.props, values: { ...had, ...realValues(values) } },
  };
}

/** The rows with the changes in them. */
export function rowsWith(rows: HqFile[], steps: Pending[]): HqFile[] {
  if (steps.length === 0) return rows;
  const gone = new Set(steps.flatMap((s) => s.gone ?? []).map(realId));
  const edits = new Map<string, RowEdit[]>();
  for (const edit of steps.flatMap((s) => s.edits ?? [])) {
    const id = realId(edit.id);
    edits.set(id, [...(edits.get(id) ?? []), edit]);
  }
  // One that the server has already may still be on its way with others.
  const known = new Set(rows.map((r) => r.id));
  const made = steps
    .flatMap((s) => s.made ?? [])
    .filter((r) => !known.has(realId(r.id)));
  return [...rows, ...made]
    .filter((r) => !gone.has(realId(r.id)))
    .map((row) => (edits.get(realId(row.id)) ?? []).reduce(editRow, row));
}
