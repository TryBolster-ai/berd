/* What a database was like at an earlier moment, worked out backwards from what it is
   like now and from what each step since has replaced. Knows nothing of storage or of
   who is asking.

   What a step replaced in one file, with only what it changed:

     a row          title, icon, position    as they were
                    trashed                  whether it was in the trash
                    in                       the file it was in, null at the top, and
                                             false when it was not there at all
                    values                   by column, null for an empty cell
     the database   columns, views           by id, null for one that was not there
                    columnOrder, viewOrder   ids
                    lost                     rows deleted forever, see whenThere() */

const BY_ID = ["values", "columns", "views"];

/** Two steps as one, where what was there before the older one counts. */
export function earlier(older, newer) {
  if (!older) return newer;
  const out = { ...newer, ...older };
  for (const key of BY_ID)
    if (older[key] && newer[key]) out[key] = { ...newer[key], ...older[key] };
  if (older.lost && newer.lost) out.lost = [...older.lost, ...newer.lost];
  return out;
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const idsOf = (list) => list.map((x) => x.id);

const replacedIn = (before, after) => {
  const now = new Map(after.map((x) => [x.id, x]));
  const was = new Map(before.map((x) => [x.id, x]));
  return Object.fromEntries(
    [...new Set([...was.keys(), ...now.keys()])]
      .filter((id) => !same(was.get(id), now.get(id)))
      .map((id) => [id, was.get(id) ?? null]),
  );
};

/** What a change of the columns and views replaced. Not which columns can be brought
    back, nor the next number, which are about now and go only forwards. */
export function replacedProps(before, after) {
  const out = {};
  for (const [things, order] of [
    ["columns", "columnOrder"],
    ["views", "viewOrder"],
  ]) {
    const by = replacedIn(before[things], after[things]);
    if (Object.keys(by).length > 0) out[things] = by;
    if (!same(idsOf(before[things]), idsOf(after[things])))
      out[order] = idsOf(before[things]);
  }
  return out;
}

const listThen = (now, was = {}, order = idsOf(now)) => {
  const all = new Map(now.map((x) => [x.id, x]));
  for (const [id, thing] of Object.entries(was)) all.set(id, thing);
  return order.map((id) => all.get(id)).filter(Boolean);
};

/** The columns and views as they were. */
export const propsThen = (now, was = {}) => ({
  columns: listThen(now.columns, was.columns, was.columnOrder),
  views: listThen(now.views, was.views, was.viewOrder),
});

/**
 * Before which steps a row was there to be seen, for one that is about to be deleted
 * forever. What it said goes with it, and this is left to say that it is missing.
 *
 * @param steps `{ step, was }` of that row, the oldest first
 * @param now `{ in, trashed }` as it is
 * @param last the number of the newest step of the database
 * @returns `[from, to]` for each stretch: it was there just before each of those steps
 */
export function whenThere(steps, now, last) {
  const out = [];
  let state = now;
  for (let i = steps.length; i >= 0; i -= 1) {
    // From the step after this one up to `to`, the row was as `state` says.
    const from = (steps[i - 1]?.step ?? 0) + 1;
    const to = steps[i]?.step ?? last;
    if (steps[i]) state = { ...state, ...steps[i].was };
    if (state.in !== now.in || state.trashed || from > to) continue;
    if (out[0]?.[0] === to + 1) out[0][0] = from;
    else out.unshift([from, to]);
  }
  return out;
}
