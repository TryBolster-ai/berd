/* What is different between two texts, word by word. A step only touches the words that
   change. So the rest of a paragraph keeps its look, its footnotes and its comments, others
   can go on typing in it, and somebody who gets suggestions sees the three words that are
   new and not a whole new paragraph. */

/** @returns [{from, to, words}], counted in letters of `before`, the first one first */
export function changesBetween(before, after) {
  const MOST = 4_000_000;
  const cut = (text) =>
    text.match(/\s+|[\p{L}\p{N}\p{M}_'’]+|[^\s\p{L}\p{N}\p{M}_'’]/gu) ?? [];
  const lengthOf = (words) => [...words.join("")].length;
  const a = cut(before);
  const b = cut(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const old = a.slice(head, a.length - tail);
  const now = b.slice(head, b.length - tail);
  if (old.length === 0 && now.length === 0) return [];

  // Pairs of words that stay, as [place in old, place in now].
  const kept = [];
  if (old.length * now.length <= MOST) {
    const width = now.length + 1;
    const best = new Uint32Array((old.length + 1) * width);
    for (let i = old.length - 1; i >= 0; i--)
      for (let j = now.length - 1; j >= 0; j--)
        best[i * width + j] =
          old[i] === now[j]
            ? best[(i + 1) * width + j + 1] + 1
            : Math.max(best[(i + 1) * width + j], best[i * width + j + 1]);
    for (let i = 0, j = 0; i < old.length && j < now.length; )
      if (old[i] === now[j]) kept.push([i++, j++]);
      else if (best[(i + 1) * width + j] >= best[i * width + j + 1]) i++;
      else j++;
  }
  kept.push([old.length, now.length]);

  const changes = [];
  let [i, j] = [0, 0];
  for (const [nextI, nextJ] of kept) {
    if (nextI > i || nextJ > j) {
      const last = changes.at(-1);
      const between = last && old.slice(last.end, i).join("");
      // Two words side by side are one change, not two with a space between them.
      if (last && !between.trim()) {
        last.words += between + now.slice(j, nextJ).join("");
        last.end = nextI;
      } else
        changes.push({
          start: i,
          end: nextI,
          words: now.slice(j, nextJ).join(""),
        });
    }
    [i, j] = [nextI + 1, nextJ + 1];
  }
  const first = lengthOf(a.slice(0, head));
  return changes.map(({ start, end, words }) => ({
    from: first + lengthOf(old.slice(0, start)),
    to: first + lengthOf(old.slice(0, end)),
    words,
  }));
}

/** Somebody can type in a paragraph while an agent, who read it before, writes it anew. Both
    count: what the agent changes is changed, and what was typed in between stays. Where both
    changed the same words, those of the person stay.
    @param read the words as the agent saw them
    @param now the letters that are there, and `wanted` those that the agent wants. Each is a
    {letter, ...} with its look
    @returns the letters that should be there */
export function mergeLetters({ read, now, wanted }) {
  const textIn = (letters) => letters.map(({ letter }) => letter).join("");
  const typed = changesBetween(read, textIn(now));
  if (typed.length === 0) return wanted;
  const asked = changesBetween(read, textIn(wanted));
  const isTaken = (one) =>
    typed.some(
      (other) =>
        (one.from < other.to && other.from < one.to) ||
        (one.from === other.from && one.words === other.words),
    );
  /** For every letter that was read, the one that it is now, and what stands before it. */
  const follow = (changes, letters) => {
    const same = [];
    const before = new Map();
    let [from, at] = [0, 0];
    const goTo = (end) => {
      while (from < end) same[from++] = letters[at++];
    };
    for (const change of changes) {
      goTo(change.from);
      const { length } = [...change.words];
      before.set(from, { change, letters: letters.slice(at, at + length) });
      from = change.to;
      at += length;
    }
    goTo([...read].length);
    return { same, before };
  };
  const theirs = follow(typed, now);
  const agents = follow(asked, wanted);

  const letters = [];
  for (let i = 0, gone = 0; i <= [...read].length; i++) {
    const [words, wish] = [theirs.before.get(i), agents.before.get(i)];
    const isWish = wish && !isTaken(wish.change);
    if (isWish) gone = Math.max(gone, wish.change.to);
    // Before a word that the agent changes, or behind what it adds at the same place.
    const added = [words?.letters ?? [], isWish ? wish.letters : []];
    if (isWish && wish.change.to === i) added.reverse();
    letters.push(...added.flat());
    if (i >= gone && theirs.same[i])
      letters.push(agents.same[i] ?? theirs.same[i]);
  }
  return letters;
}
