/* Which files are selected, as in Finder and Explorer. Kept as ids, so a list that
   others change while someone selects does not move the selection. */

export interface Selection {
  ids: ReadonlySet<string>;
  /** Where the keyboard is. */
  active: string | null;
  /** Where a range started. */
  anchor: string | null;
}

export const NOTHING: Selection = {
  ids: new Set(),
  active: null,
  anchor: null,
};

export const only = (id: string): Selection => ({
  ids: new Set([id]),
  active: id,
  anchor: id,
});

/** The keyboard is there and nothing is selected, so nothing can happen to it by
    mistake. */
export const standingOn = (id: string): Selection => ({
  ids: new Set(),
  active: id,
  anchor: id,
});

export const everything = (order: string[], now: Selection): Selection => ({
  ids: new Set(order),
  active: now.active ?? order[0] ?? null,
  anchor: now.anchor ?? order[0] ?? null,
});

const between = (order: string[], a: string | null, b: string) => {
  const from = a === null ? -1 : order.indexOf(a);
  const to = order.indexOf(b);
  if (from < 0) return [b];
  return order.slice(Math.min(from, to), Math.max(from, to) + 1);
};

/** What a click does: one file, a range with Shift, or one more or less with
    Command or Ctrl. */
export function click(
  now: Selection,
  order: string[],
  id: string,
  { shift = false, toggle = false } = {},
): Selection {
  if (shift) {
    const range = between(order, now.anchor, id);
    return {
      ids: new Set(toggle ? [...now.ids, ...range] : range),
      active: id,
      anchor: now.anchor ?? id,
    };
  }
  if (!toggle) return only(id);
  const ids = new Set(now.ids);
  if (!ids.delete(id)) ids.add(id);
  return { ids, active: id, anchor: id };
}

/** What an arrow key does. `by` is how far, a whole line in the grid. */
export function step(
  now: Selection,
  order: string[],
  by: number,
  extend: boolean,
): Selection {
  if (order.length === 0) return NOTHING;
  const at = now.active === null ? -1 : order.indexOf(now.active);
  // The first press picks the end that the arrow comes from.
  if (at < 0) return only(order[by > 0 ? 0 : order.length - 1]);
  const next = order[Math.max(0, Math.min(order.length - 1, at + by))];
  return extend ? click(now, order, next, { shift: true }) : only(next);
}

/** What a box around `hits` does. With Shift or Command it adds to what was
    selected before the box. */
export const box = (before: Selection, hits: string[]): Selection => ({
  ids: new Set([...before.ids, ...hits]),
  active: hits.at(-1) ?? before.active,
  anchor: hits[0] ?? before.anchor,
});

/** Without files that are no longer in the list. */
export function still(now: Selection, order: string[]): Selection {
  const here = new Set(order);
  const gone = [...now.ids].some((id) => !here.has(id));
  const lost = (id: string | null) => id !== null && !here.has(id);
  if (!gone && !lost(now.active)) return now;
  return {
    ids: new Set([...now.ids].filter((id) => here.has(id))),
    active: lost(now.active) ? null : now.active,
    anchor: lost(now.anchor) ? null : now.anchor,
  };
}
