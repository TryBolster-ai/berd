/* Puts things that take one or more days in a week, like in every calendar: what starts
   first is on top, and nothing lies over anything else. */

export interface Span {
  from: string;
  to: string;
}
export interface Placed<T> {
  item: T;
  /** Columns of the week, 0 to 6. */
  first: number;
  last: number;
  /** The line it is on. */
  lane: number;
  /** It goes on in the week before or after. */
  isCutLeft: boolean;
  isCutRight: boolean;
}

export function layWeek<T extends Span>(
  week: string[],
  items: T[],
): Placed<T>[] {
  const [start, end] = [week[0], week[week.length - 1]];
  const here = items
    .filter((i) => i.from <= end && i.to >= start)
    // The longer one goes first, so that short ones fill up what is left. Those that
    // are the same keep their order.
    .sort(
      (a, b) =>
        a.from.localeCompare(b.from) ||
        (b.to > b.from ? 1 : 0) - (a.to > a.from ? 1 : 0) ||
        (a.to > a.from ? b.to.localeCompare(a.to) : 0),
    );
  /** The last taken column of each line. */
  const taken: number[] = [];
  return here.map((item) => {
    const first = item.from < start ? 0 : week.indexOf(item.from);
    const last = item.to > end ? week.length - 1 : week.indexOf(item.to);
    const free = taken.findIndex((until) => until < first);
    const lane = free < 0 ? taken.length : free;
    taken[lane] = last;
    return {
      item,
      first,
      last,
      lane,
      isCutLeft: item.from < start,
      isCutRight: item.to > end,
    };
  });
}

/** How many things of each day are on lines that do not show. */
export const hiddenOn = (placed: Placed<unknown>[], shown: number) =>
  Array.from(
    { length: 7 },
    (_, day) =>
      placed.filter((p) => p.lane >= shown && p.first <= day && p.last >= day)
        .length,
  );
