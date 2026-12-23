import { FileError } from "../errors.mjs";
import { propsOf } from "./load.mjs";
import { replacedProps } from "./moment.mjs";

/* Writes databases and rows within one transaction, as a part of a step, see steps.mjs.
   Nothing here asks who is asking. */

const MAX_PROPS = 200_000;

const written = (props) => {
  const json = JSON.stringify(props);
  if (json.length > MAX_PROPS)
    throw new FileError("That is too much to keep in one row");
  return json;
};

/** The words of shared/ are for people already. */
export const saying = (work) => {
  try {
    return work();
  } catch (err) {
    throw err instanceof FileError ? err : new FileError(err.message);
  }
};

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const propsIn = (file) => (file.props_json ? JSON.parse(file.props_json) : {});

/** Where a row is, and whether it is in the trash, is not what it says. */
const SAYS = ["title", "icon", "props_json"];

export const store = {
  /** @param held the database, from step.hold() */
  async saveProps(step, held, props) {
    const json = JSON.stringify(props);
    if (json.length > MAX_PROPS)
      throw new FileError(
        "That is more than one database can have. Remove columns, options or views first",
      );
    step.replaced(held.id, held.id, replacedProps(propsOf(held), props));
    await step.tx.exec(
      "UPDATE hq_files SET props_json = ?, updated_by = ?, updated_at = ? WHERE id = ?",
      [json, step.userId, step.at, held.id],
    );
    // For the next change in the same step.
    held.props_json = json;
  },

  /** Of some values, those that say something else than the row does, as
      `{ column, from, to }`. */
  cellsThatChange(file, values = {}) {
    const now = propsIn(file).values ?? {};
    return Object.entries(values)
      .map(([column, to]) => ({ column, from: now[column] ?? null, to }))
      .filter(({ from, to }) => !same(from, to));
  },

  /**
   * Writes one row, without a word in its history.
   *
   * @param file the row as it is in hq_files
   * @param set columns of hq_files
   * @param cells see cellsThatChange()
   */
  async write(step, file, set, cells = []) {
    const all = { ...set };
    if (cells.length > 0) {
      const props = propsIn(file);
      const values = { ...props.values };
      for (const { column, to } of cells)
        if (to === null) delete values[column];
        else values[column] = to;
      all.props_json = written({ ...props, values });
    }
    if (SAYS.some((column) => column in all)) {
      all.updated_by = step.userId;
      all.updated_at = step.at;
    }
    const columns = Object.keys(all);
    if (columns.length === 0) return;
    step.changed(file, set, cells);
    await step.tx.exec(
      `UPDATE hq_files SET ${columns.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`,
      [...Object.values(all), file.id],
    );
    // For the next change to the same row.
    Object.assign(file, all);
  },

  /**
   * What someone changed in one row. What is not named stays as it is.
   *
   * @param change `title`, `icon`, `position` and `values`, where null empties a cell
   */
  async saveRow(step, file, { title, icon, position, values }) {
    const cells = store.cellsThatChange(file, values);
    const set = {
      ...(title !== undefined && title !== file.title && { title }),
      ...(icon !== undefined && icon !== file.icon && { icon }),
      ...(Number.isFinite(position) &&
        position !== file.position && { position }),
    };
    const { title: from } = file;
    await store.write(step, file, set, cells);
    if ("title" in set)
      step.happened(file.id, "renamed", { from, to: title }, file.parent_id);
    if (cells.length > 0)
      step.happened(file.id, "cells", { cells }, file.parent_id);
  },

  /** Into the trash, or back out of it. Nothing for one that is there already. */
  async trash(step, file, isGone) {
    if (Boolean(file.trashed_at) === isGone) return;
    await store.write(step, file, {
      trashed_at: isGone ? step.at : null,
      trashed_by: isGone ? step.userId : null,
    });
    step.happened(
      file.id,
      isGone ? "trashed" : "untrashed",
      {},
      file.parent_id,
    );
  },
};
