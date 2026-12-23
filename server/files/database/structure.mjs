import { FileError } from "../errors.mjs";
import { isRow, propsOf, rowOf } from "./load.mjs";
import { applyChange, convertColumn, newId } from "./shared/index.mjs";
import { saying } from "./store.mjs";

const MAX_CHANGES = 200;

/** What happened to the columns, for the history. Not their settings or the views:
    those change all the time and take nothing away. */
const columnDeeds = (before, now) => {
  const was = new Map(before.map((c) => [c.id, c]));
  const is = new Set(now.map((c) => c.id));
  return [
    ...now.flatMap((c) => {
      const old = was.get(c.id);
      if (!old) return [{ did: "added", name: c.name }];
      return [
        ...(old.name === c.name
          ? []
          : [{ did: "renamed", from: old.name, to: c.name }]),
        ...(old.type === c.type
          ? []
          : [{ did: "type", name: c.name, from: old.type, to: c.type }]),
      ];
    }),
    ...before
      .filter((c) => !is.has(c.id))
      .map((c) => ({ did: "removed", name: c.name })),
  ];
};

/**
 * Changes the columns and views of a database. shared/structure.mjs knows what each
 * change does. Here is what also touches rows or another database: another type for a
 * column, numbers for the rows, and relations that show on both sides.
 */
export function createStructure({ db, loader, store }) {
  /** The other side of a relation, with its settings as they are in this step. */
  const otherSide = async (at, databaseId, work) => {
    if (databaseId === at.id) {
      at.props = saying(() => work(at.props));
      return;
    }
    const other = await loader.open(at.userId, databaseId, "editor", at.tx);
    const held = await store.hold(at.tx, databaseId);
    const props = propsOf(held);
    await store.saveProps(
      at.tx,
      at.userId,
      databaseId,
      saying(() => work(props)),
    );
    at.touched.add(other.file.id);
  };

  const columnNow = (at, id) => at.props.columns.find((c) => c.id === id);

  /** Shows the links of a column in the other database too. */
  const showBoth = async (at, id, name) => {
    const column = columnNow(at, id);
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
  };

  /** A relation that goes away does so on both sides. */
  const letGo = async (at, column) => {
    if (column?.type !== "relation") return;
    const { databaseId, mirror, mirrorOf } = column;
    // A copy of a database knows the ids of the first one's columns, which are not its own.
    const isOurs = (c) => c.databaseId === at.id;
    if (mirror)
      await otherSide(at, databaseId, (props) =>
        props.columns.some((c) => c.id === mirror && isOurs(c))
          ? applyChange(props, { do: "column.remove", id: mirror })
          : props,
      );
    if (mirrorOf)
      await otherSide(at, databaseId, (props) =>
        props.columns.some((c) => c.id === mirrorOf && isOurs(c))
          ? applyChange(props, {
              do: "column.change",
              id: mirrorOf,
              set: { mirror: null },
            })
          : props,
      );
  };

  /**
   * One that comes back does so on both sides. When the first one is gone for good,
   * the other shows nothing and stays away.
   */
  const comeBack = async (at, column) => {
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
  };

  const addColumn = async (at, change) => {
    const column = { ...change.column, id: change.column?.id || newId() };
    if (column.type === "relation")
      // Nobody links to what they cannot see.
      await loader.open(at.userId, column.databaseId, "viewer", at.tx);
    at.props = saying(() => applyChange(at.props, { ...change, column }));
    if (change.both !== undefined) await showBoth(at, column.id, change.both);
    if (column.type === "counter") await number(at);
  };

  /** Numbers rows that have none, in the order they were made. */
  const number = async (at) => {
    let next = at.props.next ?? 1;
    const rows = (await loader.rows(at.id, at.tx))
      .filter((f) => isRow(rowOf(f)) && !rowOf(f).props?.number)
      .sort(
        (a, b) =>
          a.created_at.localeCompare(b.created_at) || a.position - b.position,
      );
    for (const file of rows) {
      await store.saveNumber(at.tx, file, next);
      next += 1;
    }
    at.props = { ...at.props, next };
    at.rows ||= rows.length > 0;
  };

  const convert = async (at, { id, to }) => {
    const column = columnNow(at, id);
    if (!column) throw new FileError("Someone deleted that column");
    if (column.type === "title" || to?.type === "title")
      throw new FileError("The name stays a name");
    // As it is within this step, with what came before in the same request.
    await store.saveProps(at.tx, at.userId, at.id, at.props);
    const world = await loader.world(at.userId, at.id, at.tx);
    const find = await loader.finder(at.userId, world, at.tx);
    // Rows this person cannot see stay as they are. Their words used to become
    // options, which everyone sees. What does not fit the new type shows as empty.
    const files = await loader.allowed(
      at.userId,
      await loader.rows(at.id, at.tx),
      at.parents,
      "viewer",
      at.tx,
    );
    const made = saying(() =>
      convertColumn(column, to, files.map(rowOf), world, find),
    );
    // What was left empty would be kept as empty.
    if (world.ranOut())
      throw new FileError("There is too much to work out to change that");
    await letGo(at, column);
    at.props = saying(() =>
      applyChange(at.props, { do: "column.put", column: made.column }),
    );
    for (const file of files)
      if (made.values.has(file.id))
        await store.saveRow(at.tx, at.userId, file, {
          values: { [id]: made.values.get(file.id) },
        });
    at.rows ||= made.values.size > 0;
    if (made.column.type === "counter") await number(at);
  };

  const carryOut = async (at, change) => {
    if (change?.do === "column.type") return convert(at, change);
    if (change?.do === "column.both")
      return showBoth(at, change.id, change.name);
    if (change?.do === "column.add") return addColumn(at, change);
    const id = change?.column?.id ?? change?.id;
    const before = columnNow(at, id);
    at.props = saying(() => applyChange(at.props, change));
    if (["column.remove", "column.put"].includes(change.do))
      await letGo(at, before);
    if (["column.put", "column.restore"].includes(change.do)) {
      const now = columnNow(at, id);
      await comeBack(at, now);
      // Rows that were made in the meantime have none.
      if (now.type === "counter") await number(at);
    }
  };

  return {
    /**
     * Carries out changes one after the other, all of them or none.
     *
     * @returns the databases that changed, and whether rows did too
     */
    async change(userId, databaseId, changes) {
      if (!Array.isArray(changes) || changes.length > MAX_CHANGES)
        throw new FileError(`Send at most ${MAX_CHANGES} changes at once`);
      const { file, parents } = await loader.open(userId, databaseId, "editor");
      return db.transaction(async (tx) => {
        const held = await store.hold(tx, file.id);
        const at = {
          tx,
          userId,
          id: file.id,
          parents,
          title: held.title,
          props: propsOf(held),
          touched: new Set([file.id]),
          rows: false,
        };
        const { columns: before } = at.props;
        for (const change of changes) await carryOut(at, change);
        await store.saveProps(tx, userId, file.id, at.props);
        const columns = columnDeeds(before, at.props.columns);
        if (columns.length > 0)
          await store.log(tx, userId, [
            { fileId: file.id, kind: "columns", detail: { columns } },
          ]);
        return { databases: [...at.touched], rows: at.rows };
      });
    },
  };
}
