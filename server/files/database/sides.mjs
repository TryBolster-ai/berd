import { FileError } from "../errors.mjs";
import { columnDeeds } from "./deeds.mjs";
import { propsOf } from "./load.mjs";
import { applyChange, newId } from "./shared/index.mjs";
import { saying, store } from "./store.mjs";

/* Relations that show in both databases. The links are kept in one column, which names
   its `mirror` in the other database, and that one is a `mirrorOf` it. What happens to
   one of the two happens to the other here.

   `at` is a change of a database that is being carried out: the `step`, the database's
   `id` and `title`, its `props` as they are by now, and what it `touched`. */

/**
 * The databases on the other side of the links of this one, also of columns that were
 * deleted and can come back.
 *
 * Whoever may change the other side holds these together with the database itself, from
 * the start, see begin() in steps.mjs. Two people used to hold one each and wait for the
 * other, and after three tries one of them was told that HQ was out of order.
 */
export const othersOf = ({ columns, removed }) =>
  [...columns, ...removed]
    .filter((c) => c.mirror || c.mirrorOf)
    .map((c) => c.databaseId);

const columnIn = (props, id) => props.columns.find((c) => c.id === id);

export function createSides({ loader }) {
  /** The other side of a relation, with its settings as they are in this step. */
  const otherSide = async (at, databaseId, work) => {
    if (databaseId === at.id) {
      at.props = saying(() => work(at.props));
      return;
    }
    const { step } = at;
    await loader.open(step.userId, databaseId, "editor", step.tx);
    const held = await step.hold(databaseId);
    const props = propsOf(held);
    const next = saying(() => work(props));
    if (next === props) return;
    await store.saveProps(step, held, next);
    const columns = columnDeeds(props.columns, next.columns);
    // Its people used to find a column gone, and nothing about it in the history.
    if (columns.length > 0)
      step.happened(databaseId, "columns", { columns }, databaseId);
    at.touched.add(databaseId);
  };

  return {
    /** Shows the links of a column in the other database too. */
    async showBoth(at, id, name) {
      const column = columnIn(at.props, id);
      if (column?.type !== "relation" || column.mirror || column.mirrorOf)
        throw new FileError("That column shows on both sides already");
      const mirror = {
        id: newId(),
        type: "relation",
        name: name || at.title || "Related",
        databaseId: at.id,
        mirrorOf: id,
      };
      await otherSide(at, column.databaseId, (props) =>
        applyChange(props, { do: "column.add", column: mirror }),
      );
      at.props = applyChange(at.props, {
        do: "column.change",
        id,
        set: { mirror: mirror.id },
      });
    },

    /** A relation that goes away does so on both sides. */
    async letGo(at, column) {
      if (column?.type !== "relation") return;
      const { databaseId, mirror, mirrorOf } = column;
      // A copy of a database knows the ids of the first one's columns, which are not its
      // own.
      const isThere = (props, id) => columnIn(props, id)?.databaseId === at.id;
      if (mirror)
        await otherSide(at, databaseId, (props) =>
          isThere(props, mirror)
            ? applyChange(props, { do: "column.remove", id: mirror })
            : props,
        );
      if (mirrorOf)
        await otherSide(at, databaseId, (props) =>
          isThere(props, mirrorOf)
            ? applyChange(props, {
                do: "column.change",
                id: mirrorOf,
                set: { mirror: null },
              })
            : props,
        );
    },

    /**
     * One that comes back does so on both sides. When the first one is gone for good,
     * the other shows nothing and stays away.
     */
    async comeBack(at, column) {
      const { databaseId, mirror, mirrorOf } = column;
      const other = mirror ?? mirrorOf;
      if (column.type !== "relation" || !other) return;
      let isBack = false;
      await otherSide(at, databaseId, (props) => {
        const isOurs = (c) => c.id === other && c.databaseId === at.id;
        let next = props;
        if (mirror && props.removed.some(isOurs))
          next = applyChange(props, { do: "column.restore", id: mirror });
        const found = next.columns.find(isOurs);
        isBack = Boolean(found) && (found.mirror ?? column.id) === column.id;
        return isBack && mirrorOf
          ? applyChange(next, {
              do: "column.change",
              id: mirrorOf,
              set: { mirror: column.id },
            })
          : next;
      });
      if (isBack) return;
      if (mirrorOf)
        throw new FileError("That column can no longer be brought back");
      at.props = applyChange(at.props, {
        do: "column.change",
        id: column.id,
        set: { mirror: null },
      });
    },
  };
}
