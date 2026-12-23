import { FileError } from "../errors.mjs";
import { columnDeeds } from "./deeds.mjs";
import { propsOf } from "./load.mjs";
import { numberRows } from "./numbers.mjs";
import { applyChange, newId } from "./shared/index.mjs";
import { othersOf } from "./sides.mjs";
import { saying, store } from "./store.mjs";

const MAX_CHANGES = 200;

/**
 * Changes the columns and views of a database. shared/structure.mjs knows what each
 * change does. Here is what also touches rows or another database: another type for a
 * column, numbers for the rows, and relations that show on both sides. Those have
 * modules of their own: convert.mjs, numbers.mjs and sides.mjs.
 */
export function createStructure({ db, loader, steps, sides, conversion }) {
  const columnNow = (at, id) => at.props.columns.find((c) => c.id === id);

  const addColumn = async (at, change) => {
    const column = { ...change.column, id: change.column?.id || newId() };
    if (column.type === "relation")
      // Nobody links to what they cannot see.
      await loader.open(
        at.step.userId,
        column.databaseId,
        "viewer",
        at.step.tx,
      );
    at.props = saying(() => applyChange(at.props, { ...change, column }));
    if (change.both !== undefined)
      await sides.showBoth(at, column.id, change.both);
    if (column.type === "counter") await number(at);
  };

  const number = async (at) => {
    const { tx } = at.step;
    const next = at.props.next ?? 1;
    const free = await numberRows(tx, await loader.rows(at.id, tx), next);
    at.props = { ...at.props, next: free };
    at.rows ||= free > next;
  };

  /** Writes the cells of one column. @param values by the id of the row */
  const fill = async (at, id, files, values) => {
    for (const file of files)
      if (values.has(file.id))
        await store.write(
          at.step,
          file,
          {},
          store.cellsThatChange(file, { [id]: values.get(file.id) }),
        );
    at.rows ||= values.size > 0;
  };

  const changeType = async (at, { id, to }) => {
    const column = columnNow(at, id);
    if (!column) throw new FileError("Someone deleted that column");
    if (column.type === "title" || to?.type === "title")
      throw new FileError("The name stays a name");
    // As it is within this step, with what came before in the same request.
    await store.saveProps(at.step, at.held, at.props);
    const made = await conversion.convert(at, column, to);
    await sides.letGo(at, column);
    at.props = saying(() =>
      applyChange(at.props, { do: "column.put", column: made.column }),
    );
    await fill(at, id, made.files, made.values);
    at.leftOut.names += made.leftOut.names;
    at.leftOut.rows += made.leftOut.rows;
    if (made.column.type === "counter") await number(at);
  };

  /** The old type again, for someone who takes the new one back. Their browser sends what
      was in the cells. This is for the rows that it does not know or may not change, which
      got the new type too. */
  const readOthers = async (at, from, to) => {
    await store.saveProps(at.step, at.held, at.props);
    const files = await conversion.notTheirs(at);
    await fill(at, to.id, files, await conversion.readAs(at, files, from, to));
  };

  const carryOut = async (at, change) => {
    if (change?.do === "column.type") return changeType(at, change);
    if (change?.do === "column.both")
      return sides.showBoth(at, change.id, change.name);
    if (change?.do === "column.add") return addColumn(at, change);
    const id = change?.column?.id ?? change?.id;
    const before = columnNow(at, id);
    const next = saying(() => applyChange(at.props, change));
    const put = next.columns.find((c) => c.id === id);
    if (change.do === "column.put" && put.type !== before.type)
      await readOthers(at, before, put);
    at.props = next;
    if (["column.remove", "column.put"].includes(change.do))
      await sides.letGo(at, before);
    if (["column.put", "column.restore"].includes(change.do)) {
      const now = columnNow(at, id);
      await sides.comeBack(at, now);
      // Rows that were made in the meantime have none.
      if (now.type === "counter") await number(at);
    }
  };

  return {
    /**
     * Carries out changes one after the other, all of them or none.
     *
     * @returns the `databases` that changed, whether `rows` did too, and what was
     *   `leftOut` of a column that got another type, see convert.mjs
     */
    async change(userId, databaseId, changes) {
      if (!Array.isArray(changes) || changes.length > MAX_CHANGES)
        throw new FileError(`Send at most ${MAX_CHANGES} changes at once`);
      const { file, parents, access, props } = await loader.open(
        userId,
        databaseId,
        "editor",
      );
      const around = [file.id, ...othersOf(props)];
      return db.transaction(async (tx) => {
        const step = await steps.begin(tx, userId, around);
        const held = await step.hold(file.id);
        const at = {
          step,
          held,
          id: file.id,
          parents,
          audience: access.audience(file.id),
          title: held.title,
          props: propsOf(held),
          touched: new Set([file.id]),
          rows: false,
          leftOut: { names: 0, rows: 0 },
        };
        const { columns: before } = at.props;
        for (const change of changes) await carryOut(at, change);
        await store.saveProps(step, held, at.props);
        const columns = columnDeeds(before, at.props.columns);
        if (columns.length > 0)
          step.happened(file.id, "columns", { columns }, file.id);
        await step.end();
        return {
          databases: [...at.touched],
          rows: at.rows,
          leftOut: at.leftOut,
        };
      });
    },
  };
}
