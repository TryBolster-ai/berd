import { FileError } from "../errors.mjs";
import { logEvents } from "../events.mjs";

/* Writes databases and rows within one transaction. Nothing here asks who is asking. */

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

export function createStore({ tree, now }) {
  return {
    /** For the history. */
    log: (tx, userId, events) => logEvents(tx, userId, now(), events),

    /** Kept from others until `tx` ends, so that changes come one after the other. */
    hold: (tx, databaseId) =>
      tx.queryOne(`SELECT * FROM hq_files WHERE id = ?${tx.rowLock ?? ""}`, [
        databaseId,
      ]),

    async saveProps(tx, userId, databaseId, props) {
      const json = JSON.stringify(props);
      if (json.length > MAX_PROPS)
        throw new FileError(
          "That is more than one database can have. Remove columns, options or views first",
        );
      await tx.exec(
        "UPDATE hq_files SET props_json = ?, updated_by = ?, updated_at = ? WHERE id = ?",
        [json, userId, now(), databaseId],
      );
    },

    /**
     * Changes one row and leaves alone what is not named.
     *
     * @param file the row as it is in hq_files
     * @param change `title`, `icon`, `position` and `values`, where null empties a cell
     * @returns the cells that say something else now, as `{ column, from, to }`
     */
    async saveRow(tx, userId, file, { title, icon, position, values }) {
      const set = {};
      const cells = [];
      if (title !== undefined && title !== file.title) {
        set.title = title;
        await tree.log(tx, userId, file.id, "renamed", {
          from: file.title,
          to: title,
        });
      }
      if (icon !== undefined) set.icon = icon;
      if (values && Object.keys(values).length > 0) {
        const props = file.props_json ? JSON.parse(file.props_json) : {};
        const next = { ...props.values, ...values };
        for (const [column, to] of Object.entries(values)) {
          const from = props.values?.[column] ?? null;
          if (!same(from, to)) cells.push({ column, from, to });
        }
        for (const [id, value] of Object.entries(next))
          if (value === null) delete next[id];
        set.props_json = written({ ...props, values: next });
      }
      // Putting a row somewhere else does not change what it says.
      if (Object.keys(set).length > 0) {
        set.updated_by = userId;
        set.updated_at = now();
      }
      if (Number.isFinite(position)) set.position = position;
      const columns = Object.keys(set);
      if (columns.length === 0) return cells;
      await tx.exec(
        `UPDATE hq_files SET ${columns.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`,
        [...Object.values(set), file.id],
      );
      // For the next change to the same row.
      if (set.props_json) file.props_json = set.props_json;
      return cells;
    },

    async saveNumber(tx, file, number) {
      const props = file.props_json ? JSON.parse(file.props_json) : {};
      await tx.exec("UPDATE hq_files SET props_json = ? WHERE id = ?", [
        written({ ...props, number }),
        file.id,
      ]);
    },
  };
}
