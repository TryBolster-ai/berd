import { FileError } from "../errors.mjs";

/* A page as a list of blocks, and changes to some of them. The agent answers after
   seconds or minutes, while people go on typing, so its changes are worked out
   against the page it saw and then placed in the page as it is now. */

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Where each block of `before` is in `after`, or -1 for one that was changed or
 * removed. Finds the longest run of blocks both have in the same order.
 */
export function align(before, after) {
  const map = new Array(before.length).fill(-1);
  let start = 0;
  while (
    start < before.length &&
    start < after.length &&
    same(before[start], after[start])
  ) {
    map[start] = start;
    start += 1;
  }
  let endA = before.length;
  let endB = after.length;
  while (
    endA > start &&
    endB > start &&
    same(before[endA - 1], after[endB - 1])
  )
    map[--endA] = --endB;

  // Usually nothing is left here but the few blocks that differ.
  const a = before.slice(start, endA).map((b) => JSON.stringify(b));
  const b = after.slice(start, endB).map((x) => JSON.stringify(x));
  const longest = Array.from(
    { length: a.length + 1 },
    () => new Uint32Array(b.length + 1),
  );
  for (let i = a.length - 1; i >= 0; i -= 1)
    for (let j = b.length - 1; j >= 0; j -= 1)
      longest[i][j] =
        a[i] === b[j]
          ? longest[i + 1][j + 1] + 1
          : Math.max(longest[i + 1][j], longest[i][j + 1]);
  for (let i = 0, j = 0; i < a.length && j < b.length; )
    if (a[i] === b[j]) map[start + i++] = start + j++;
    else if (longest[i + 1][j] >= longest[i][j + 1]) i += 1;
    else j += 1;
  return map;
}

/**
 * @param edits `{ from, to, content }`: the blocks from `from` up to but not
 *   including `to` become `content`. An empty range adds before `from`.
 * @param seen the blocks the edits are about
 * @param now the blocks as they are
 * @returns the new blocks. Everything not named by an edit stays exactly as it is.
 */
export function applyEdits(now, edits, seen = now) {
  const map = align(seen, now);
  const ordered = [...edits].sort((a, b) => a.from - b.from || a.to - b.to);
  const placed = ordered.map(({ from, to, content }, i) => {
    if (from < 0 || to > seen.length || from > to)
      throw new FileError("There is no such block");
    if (i > 0 && from < ordered[i - 1].to)
      throw new FileError("Two of the changes are about the same block");
    const touched = map.slice(from, to);
    if (touched.includes(-1))
      throw new FileError(
        "Someone changed that part of the page meanwhile",
        409,
      );
    if (touched.length > 0) {
      const last = touched.at(-1) + 1;
      if (last - touched[0] !== touched.length)
        throw new FileError(
          "Someone added something to that part of the page meanwhile",
          409,
        );
      return { from: touched[0], to: last, content };
    }
    // After the nearest block before it that is still there.
    let before = from - 1;
    while (before >= 0 && map[before] === -1) before -= 1;
    const at = before < 0 ? 0 : map[before] + 1;
    return { from: at, to: at, content };
  });
  const out = [...now];
  for (const { from, to, content } of placed.reverse())
    out.splice(from, to - from, ...content);
  return out;
}

/** The edits that turn `before` into `after`. */
export function editsBetween(before, after) {
  const map = align(before, after);
  const edits = [];
  let from = 0;
  let at = 0;
  for (let i = 0; i <= before.length; i += 1) {
    const kept = i === before.length ? after.length : map[i];
    if (kept === -1) continue;
    if (i > from || kept > at)
      edits.push({ from, to: i, content: after.slice(at, kept) });
    from = i + 1;
    at = kept + 1;
  }
  return edits;
}
