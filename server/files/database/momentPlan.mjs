import { atLeast, audienceDiffers, makesOwner } from "../access.mjs";
import { columnDeeds, columnsSetUp } from "./deeds.mjs";
import { isRow, propsOf, rowOf } from "./load.mjs";
import { propsThen, replacedProps } from "./moment.mjs";
import { past } from "./past.mjs";
import { freeName, returnTo } from "./shared/index.mjs";
import { store } from "./store.mjs";

/* What it takes for a database to be as it was before a step. Changes nothing, so that a
   person can read what would happen first, see goBack.mjs. */

/** How many rows are named. The others are counted. */
const NAMED = 3;

const pick = (values = {}, columns) =>
  Object.fromEntries(
    Object.entries(values).filter(([id]) => columns.some((c) => c.id === id)),
  );

/** Which column in which other database this one goes with. */
const otherSide = (at, c) =>
  c?.type === "relation" && c.databaseId !== at.id && (c.mirror || c.mirrorOf)
    ? [c.databaseId, c.mirror, c.mirrorOf].join()
    : "";

/** The columns whose cells are read as something else after the plan than they are now,
    as `{ from, to }` by id. Also of one that is among the deleted ones by now. */
const readAnew = ({ columns, removed }, after) => {
  const now = new Map([...removed, ...columns].map((c) => [c.id, c]));
  return new Map(
    after
      .map((to) => ({ from: now.get(to.id), to }))
      .filter(({ from, to }) => from && from.type !== to.type)
      .map((pair) => [pair.to.id, pair]),
  );
};

export function createMomentPlan({ loader, lookup, conversion }) {
  /**
   * The columns as they were, as far as other databases let them. A relation that shows
   * on both sides comes and goes in the other database too, which this person may not
   * be allowed to change, and which can have lost its side for good.
   */
  const planColumns = async (at, then) => {
    const { tx, userId } = at.step;
    const plan = { columns: [], leaves: [], comes: [], stays: [], alone: [] };
    const otherProps = async (id) => {
      const open = await loader
        .open(userId, id, "editor", tx)
        .catch(() => null);
      return open && propsOf(open.file);
    };
    const byId = (list) => new Map(list.map((c) => [c.id, c]));
    const [was, is] = [byId(then), byId(at.props.columns)];
    for (const id of new Set([...was.keys(), ...is.keys()])) {
      const [old, now] = [was.get(id), is.get(id)];
      if (otherSide(at, old) === otherSide(at, now)) {
        if (old) plan.columns.push(old);
        continue;
      }
      const toLeave = !otherSide(at, now) || (await otherProps(now.databaseId));
      const there = otherSide(at, old) && (await otherProps(old.databaseId));
      const source =
        old?.mirrorOf && there?.columns.find((c) => c.id === old.mirrorOf);
      const cannotCome =
        old?.mirrorOf &&
        otherSide(at, old) &&
        !(source?.databaseId === at.id && [null, id].includes(source.mirror));
      if (!toLeave || cannotCome) {
        plan.stays.push((old ?? now).name);
        if (now)
          plan.columns.push({ ...now, name: freeName(then, now.name, id) });
        continue;
      }
      if (now && otherSide(at, now)) plan.leaves.push(now);
      if (old && otherSide(at, old) && !there) {
        plan.alone.push(old.name);
        plan.columns.push({ ...old, mirror: null });
      } else if (old) {
        plan.columns.push(old);
        if (there) plan.comes.push(old);
      }
    }
    return plan;
  };

  /** Whether a row can go back to where it was. Not when that changes who can open it, or
      who owns it: whoever moved it may have meant just that. */
  const canGoTo = async (tx, userId, file, target) => {
    const parents = target ? await lookup.withParents(target, tx) : [];
    const isGone = target && parents.length === 0;
    if (isGone || parents.some((p) => p.trashed_at || p.id === file.id))
      return false;
    const now = await lookup.accessTo(
      await lookup.withParents(file.id, tx),
      tx,
    );
    const moved = { ...file, parent_id: target };
    const then = await lookup.accessTo([moved, ...parents], tx);
    if (target && !atLeast(then.roleOf(userId, target), "editor")) return false;
    const [here, there] = [now, then].map((a) => a.audience(file.id));
    return !audienceDiffers(here, there) && !makesOwner(here, there);
  };

  /** What rows that came since say in columns that get their old type back, as values by
      the id of the row. There is no earlier value of those. */
  const valuesOfNew = async (at, files, anew) => {
    const out = new Map(files.map((f) => [f.id, {}]));
    for (const { from, to } of anew.values())
      for (const [id, value] of await conversion.readAs(at, files, from, to))
        out.get(id)[to.id] = value;
    return out;
  };

  /** What of `file` is not as it was, as columns of hq_files and cells. Null when it was
      not a row then and is none now.
      @param values see valuesOfNew, for a row that came since */
  const rowThen = (at, file, was, columns, values) => {
    const isHere = file.parent_id === at.id;
    const wasHere = "in" in was ? was.in === at.id : isHere;
    if (!isHere && !wasHere) return null;
    const wasTrashed =
      was.in === false || (was.trashed ?? Boolean(file.trashed_at));
    const set = {};
    if (wasTrashed !== Boolean(file.trashed_at)) {
      set.trashed_at = wasTrashed ? at.step.at : null;
      set.trashed_by = wasTrashed ? at.step.userId : null;
    }
    const isThere = isHere && !file.trashed_at;
    const wasThere = wasHere && !wasTrashed;
    // A column that came since goes with what is in it, and can be brought back so.
    const cells = store.cellsThatChange(
      file,
      wasHere ? pick(was.values, columns) : values,
    );
    // One that was made since keeps what it says, in the trash.
    if (was.in === false) return { set, cells, isThere, wasThere };
    if (was.in !== undefined && was.in !== file.parent_id)
      set.parent_id = was.in;
    for (const column of wasHere ? ["title", "icon", "position"] : ["position"])
      if (column in was && was[column] !== file[column])
        set[column] = was[column];
    return { set, cells, isThere, wasThere };
  };

  /**
   * @returns the `rows` that go back, how many that this person sees stay because they are
   *   `readOnly` for them or cannot be `moved`, and the cells that go `along` with their
   *   column in rows that stay. Nothing is said about those: not that they are there
   */
  const planRows = async (at, was, columns) => {
    const { tx, userId } = at.step;
    // The first few are named, and should be the first ones on screen.
    const files = (await loader.byIds(was.keys(), tx)).sort(
      (a, b) => a.position - b.position,
    );
    const [inside, elsewhere] = [true, false].map((isIn) =>
      files.filter((f) => (f.parent_id === at.id) === isIn),
    );
    const parentIds = new Set(elsewhere.map((f) => f.parent_id));
    const around = await loader.byIds(parentIds, tx, { up: true });
    const allowed = async (needed) =>
      new Set([
        ...(await loader.allowed(userId, inside, at.parents, needed, tx)),
        ...(await loader.allowed(userId, elsewhere, around, needed, tx)),
      ]);
    const [seen, may] = [await allowed("viewer"), await allowed("editor")];
    const anew = readAnew(at.props, columns);
    const isNew = ({ id }) => (was.get(id).in ?? at.id) !== at.id;
    const values = await valuesOfNew(at, inside.filter(isNew), anew);
    const plan = { rows: [], along: [], readOnly: 0, moved: 0 };
    for (const file of files) {
      const row = rowThen(
        at,
        file,
        was.get(file.id),
        columns,
        values.get(file.id),
      );
      if (!row || Object.keys(row.set).length + row.cells.length === 0)
        continue;
      const cannotMove =
        may.has(file) &&
        "parent_id" in row.set &&
        !(await canGoTo(tx, userId, file, row.set.parent_id));
      if (may.has(file) && !cannotMove) {
        plan.rows.push({ ...row, file, title: row.set.title ?? file.title });
        continue;
      }
      if (seen.has(file) && (row.isThere || row.wasThere))
        plan[cannotMove ? "moved" : "readOnly"] += 1;
      // It stays as it is, but in a column with its old type it has to say so in that.
      const cells = row.cells.filter((c) => anew.has(c.column));
      if (file.parent_id === at.id && cells.length > 0)
        plan.along.push({ file, cells });
    }
    return plan;
  };

  const some = (rows) => ({
    count: rows.length,
    names: rows.slice(0, NAMED).map((r) => r.title),
  });

  /**
   * @param at see sides.mjs, with the `access` and `parents` of the database
   * @param number of the step to go back to before
   * @returns `props`, the columns that `leaves` or `comes` in another database too, the
   *   `rows` with what to write in each, the cells that go `along`, and `says` for the
   *   person
   */
  return async function planFor(at, number) {
    const { tx, userId } = at.step;
    const was = await past.since(tx, at.id, number);
    const settings = was.get(at.id) ?? {};
    was.delete(at.id);
    const then = propsThen(at.props, settings);
    const { columns, leaves, comes, stays, alone } = await planColumns(
      at,
      then.columns,
    );
    const props = returnTo(at.props, then, columns);
    const { rows, along, readOnly, moved } = await planRows(at, was, columns);

    const of = (test) =>
      some(rows.filter((r) => isRow(rowOf(r.file)) && test(r)));
    const isBoth = (r) => r.isThere && r.wasThere;
    const saysMore = (r) =>
      r.cells.length > 0 || "title" in r.set || "icon" in r.set;
    const replaced = replacedProps(at.props, props);
    const lost = (settings.lost ?? []).filter(
      ({ there, people }) =>
        there.some(([from, to]) => from <= number && number <= to) &&
        (!people || people.includes(userId) || at.access.isAdmin(userId)),
    );
    return {
      props,
      leaves,
      comes,
      rows,
      along,
      isEmpty: rows.length === 0 && Object.keys(replaced).length === 0,
      says: {
        rows: {
          changed: of((r) => isBoth(r) && saysMore(r)),
          back: of((r) => !r.isThere && r.wasThere),
          gone: of((r) => r.isThere && !r.wasThere && r.set.trashed_at),
          away: of((r) => r.isThere && !r.wasThere && !r.set.trashed_at),
          placed: of((r) => isBoth(r) && !saysMore(r)).count,
        },
        templates: rows.filter(
          (r) => !isRow(rowOf(r.file)) && (r.isThere || r.wasThere),
        ).length,
        columns: columnDeeds(at.props.columns, props.columns),
        settings: columnsSetUp(at.props.columns, props.columns),
        columnOrder: Boolean(replaced.columnOrder) && !replaced.columns,
        views:
          Object.keys(replaced.views ?? {}).length ||
          Number(Boolean(replaced.viewOrder)),
        stays: { readOnly, moved, lost: lost.length, columns: stays, alone },
      },
    };
  };
}
