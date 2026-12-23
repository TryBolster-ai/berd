import { FileError } from "../errors.mjs";
import { propsOf } from "./load.mjs";
import { numberRows } from "./numbers.mjs";
import { past } from "./past.mjs";
import { othersOf } from "./sides.mjs";
import { store } from "./store.mjs";

const gone = () =>
  new FileError("That is no longer in the history of this database", 404);

/**
 * Puts a whole database back to how it was before one entry of its history: the cells,
 * the rows, also those thrown away since, the columns with what was in them, their
 * options and the views.
 *
 * It is one change like any other. The history has one entry for it, which everything can
 * go back to before as well, so nothing that came after the moment is lost: rows that are
 * newer are in the trash, and newer columns among the deleted ones.
 *
 * It leaves alone who may open what, what is written in the pages of rows, the name and
 * icon of the database, and every row this person may not change. Only what those say in
 * a column that gets its old type back goes back too, as it could not be read otherwise.
 * The numbers of rows go on counting. Links that show here and are kept in another
 * database are part of that one.
 */
export function createGoBack({
  db,
  loader,
  lookup,
  steps,
  sides,
  planFor,
  brain,
  announce,
}) {
  /** Reads what happens within a transaction that keeps the database from others. */
  const begin = async (tx, userId, databaseId, eventId) => {
    const { file, parents, access, props } = await loader.open(
      userId,
      databaseId,
      "editor",
      tx,
    );
    const step = await steps.begin(tx, userId, [file.id, ...othersOf(props)]);
    const held = await step.hold(file.id);
    const event = await tx.queryOne(
      "SELECT * FROM hq_file_events WHERE id = ? AND database_id = ?",
      [String(eventId ?? ""), file.id],
    );
    const isKept = event?.step >= (await past.oldest(tx, file.id));
    if (!event?.step || !isKept) throw gone();
    // Nor does it say that there is something they may not see.
    if (event.file_id !== file.id)
      await lookup
        .open(userId, event.file_id, "viewer", { inTrash: true, tx })
        .catch(() => {
          throw gone();
        });
    const at = {
      step,
      held,
      parents,
      access,
      audience: access.audience(file.id),
      id: file.id,
      title: held.title,
      props: propsOf(held),
      touched: new Set(),
    };
    const plan = await planFor(at, event.step);
    return { at, event, plan, state: await past.state(tx, file.id) };
  };

  /** Whether the database is as it was when it had that state. Also when something was
      changed since and changed back, as the keys that undo do. */
  const isStill = async ({ at, state }, seen) => {
    if (seen === state) return true;
    const step = Number.parseInt(seen, 10);
    if (!step || (await past.state(at.step.tx, at.id, step)) !== seen)
      return false;
    return (await planFor(at, step + 1)).isEmpty;
  };

  const carryOut = async (at, event, plan) => {
    const { step } = at;
    const { props, leaves, comes, rows, along, says } = plan;
    const before = event.created_at;
    at.props = props;
    for (const column of leaves) await sides.letGo(at, column);
    for (const column of comes) await sides.comeBack(at, column);
    for (const { file, set, cells, isThere, wasThere } of rows) {
      const from = file.title;
      // Where it goes can be another database, which keeps a step of its own.
      if (set.parent_id) await step.hold(set.parent_id);
      await store.write(step, file, set, cells);
      // For its own page. The history of the database has one entry for all of it.
      step.happened(
        file.id,
        "putBack",
        {
          before,
          cells,
          ...("title" in set && { title: { from, to: set.title } }),
          ...(isThere !== wasThere && { isThere: wasThere }),
        },
        at.id,
      );
    }
    for (const { file, cells } of along)
      await store.write(step, file, {}, cells);
    // Rows that were made while the column was away have no number yet.
    if (at.props.columns.some((c) => c.type === "counter")) {
      const all = await loader.rows(at.id, step.tx);
      const next = await numberRows(step.tx, all, at.props.next ?? 1);
      at.props = { ...at.props, next };
    }
    await store.saveProps(step, at.held, at.props);
    const { columns, settings, columnOrder, views } = says;
    step.happened(
      at.id,
      "putBack",
      { before, columns, settings, columnOrder, views },
      at.id,
    );
    await step.end();
  };

  const newestEntry = (tx, databaseId) =>
    tx.queryOne(
      "SELECT id FROM hq_file_events WHERE file_id = ? AND kind = 'putBack' ORDER BY step DESC LIMIT 1",
      [databaseId],
    );

  return {
    /**
     * What would change, to read before it happens.
     *
     * @returns `says`, see momentPlan.mjs, and the `state` this is true for
     */
    look: (userId, databaseId, eventId) =>
      db.transaction(async (tx) => {
        const { plan, state } = await begin(tx, userId, databaseId, eventId);
        return { ...plan.says, isEmpty: plan.isEmpty, state };
      }),

    /**
     * @param state from look(). When someone changed the database since, it is refused:
     *   their change would go too, and nobody has read about that
     * @returns the `eventId` of the new entry and the `state` after it, to take it back
     */
    async putBack(userId, databaseId, { eventId, state }) {
      let moved = [];
      let touched = [];
      const done = await db.transaction(async (tx) => {
        const begun = await begin(tx, userId, databaseId, eventId);
        const { at, event, plan } = begun;
        if (!(await isStill(begun, state)))
          throw new FileError(
            "This database was changed since then, so nothing was put back",
            409,
          );
        if (plan.isEmpty)
          throw new FileError("Everything is as it was then already");
        moved = plan.rows
          .filter(({ set }) => "parent_id" in set || "trashed_at" in set)
          .map(({ file, set }) => ({
            id: file.id,
            within: "parent_id" in set ? [file.parent_id, set.parent_id] : [],
          }));
        await carryOut(at, event, plan);
        touched = [...at.touched];
        const entry = await newestEntry(tx, at.id);
        return { eventId: entry.id, state: await past.state(tx, at.id) };
      });
      await announce(databaseId, { tree: true });
      for (const id of touched) await announce(id, { tree: true });
      for (const { id, within } of moved)
        if (within.length > 0) await announce(id, { tree: true, within });
      // Pages of the company brain can be in a row that came or went.
      const contents = [];
      for (const { id } of moved)
        contents.push(...(await lookup.withContents(id)));
      await brain.settle(contents);
      return done;
    },
  };
}
