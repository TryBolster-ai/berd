/* Which items of one list are still there in another. */

/** An item of the old list, of the new list, or one from each that belong
    together. */
export type Step<T> = [before: T, after: T] | [before: T, null] | [null, T];

/* Beyond this many comparisons the parts between are shown as replaced. A page
   that long and that different is not read word by word, and it would take
   seconds. */
const MOST = 4_000_000;

/**
 * Pairs up two lists in order, so that the pairs score the most together. What is
 * gone comes before what took its place.
 *
 * @param score how well two items belong together. Zero never pairs them.
 */
export function align<T>(
  before: T[],
  after: T[],
  score: (a: T, b: T) => number,
): Step<T>[] {
  const n = before.length;
  const m = after.length;
  if (n === 0 || m === 0 || n * m > MOST) return apart(before, after);
  const width = m + 1;
  const best = new Float32Array((n + 1) * width);
  const scores = new Float32Array(n * m);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) {
      const s = score(before[i], after[j]);
      scores[i * m + j] = s;
      best[i * width + j] = Math.max(
        best[(i + 1) * width + j],
        best[i * width + j + 1],
        s > 0 ? s + best[(i + 1) * width + j + 1] : 0,
      );
    }
  const steps: Step<T>[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    const s = scores[i * m + j];
    const here = best[i * width + j];
    if (s > 0 && here <= Math.fround(s + best[(i + 1) * width + j + 1])) {
      steps.push([before[i++], after[j++]]);
    } else if (here <= best[(i + 1) * width + j])
      steps.push([before[i++], null]);
    else steps.push([null, after[j++]]);
  }
  return goneFirst([...steps, ...apart(before.slice(i), after.slice(j))]);
}

/** Leaves out what is the same at both ends first. Most edits are small. */
export function alignMiddle<T>(
  before: T[],
  after: T[],
  same: (a: T, b: T) => boolean,
  middle: (before: T[], after: T[]) => Step<T>[],
): Step<T>[] {
  let start = 0;
  const most = Math.min(before.length, after.length);
  while (start < most && same(before[start], after[start])) start++;
  let end = 0;
  while (
    end < most - start &&
    same(before[before.length - 1 - end], after[after.length - 1 - end])
  )
    end++;
  return [
    ...before.slice(0, start).map((b, i): Step<T> => [b, after[i]]),
    ...middle(
      before.slice(start, before.length - end),
      after.slice(start, after.length - end),
    ),
    ...before
      .slice(before.length - end)
      .map((b, i): Step<T> => [b, after[after.length - end + i]]),
  ];
}

const apart = <T>(before: T[], after: T[]): Step<T>[] => [
  ...before.map((b): Step<T> => [b, null]),
  ...after.map((a): Step<T> => [null, a]),
];

function goneFirst<T>(steps: Step<T>[]) {
  const out: Step<T>[] = [];
  let added: Step<T>[] = [];
  for (const step of steps) {
    if (step[0] === null) {
      added.push(step);
      continue;
    }
    if (step[1] !== null) {
      out.push(...added);
      added = [];
    }
    out.push(step);
  }
  return [...out, ...added];
}
