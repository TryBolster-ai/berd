/* Above this many combinations, a search for the best pairs takes too long. */
const MOST = 250_000;

/** How often each item is in a range: its place when once, or -1 for more. */
const once = (list, from, to, idOf) => {
  const places = new Map();
  for (let i = from; i < to; i += 1) {
    const id = idOf(list[i]);
    places.set(id, places.has(id) ? -1 : i);
  }
  return places;
};

/** The longest run of items that are once on both sides, in the same order. */
function anchors(a, b, idOf, { s, ea, r, eb }) {
  const left = once(a, s, ea, idOf);
  const right = once(b, r, eb, idOf);
  const piles = [];
  const before = new Map();
  for (const [id, i] of left) {
    const j = i < 0 ? -1 : (right.get(id) ?? -1);
    if (j < 0) continue;
    let low = 0;
    let high = piles.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (piles[middle][1] < j) low = middle + 1;
      else high = middle;
    }
    const pair = [i, j];
    piles[low] = pair;
    before.set(pair, piles[low - 1]);
  }
  const out = [];
  for (let pair = piles.at(-1); pair; pair = before.get(pair)) out.push(pair);
  return out.reverse();
}

/** The pairs with the best scores together. */
function best(a, b, score, { s, ea, r, eb }) {
  const n = ea - s;
  const m = eb - r;
  const out = [];
  if (n * m > MOST) {
    for (let i = 0; i < Math.min(n, m); i += 1)
      if (score(a[s + i], b[r + i]) > 0) out.push([s + i, r + i]);
    return out;
  }
  const width = m + 1;
  const total = new Float64Array((n + 1) * width);
  const scores = new Float64Array(n * m);
  for (let i = n - 1; i >= 0; i -= 1)
    for (let j = m - 1; j >= 0; j -= 1) {
      const value = score(a[s + i], b[r + j]);
      scores[i * m + j] = value;
      total[i * width + j] = Math.max(
        total[(i + 1) * width + j],
        total[i * width + j + 1],
        value && value + total[(i + 1) * width + j + 1],
      );
    }
  for (let i = 0, j = 0; i < n && j < m; ) {
    const value = scores[i * m + j];
    const here = total[i * width + j];
    if (value && here === value + total[(i + 1) * width + j + 1])
      out.push([s + i++, r + j++]);
    else if (here === total[(i + 1) * width + j]) i += 1;
    else j += 1;
  }
  return out;
}

/**
 * Which items of two lists belong together, as `[place in a, place in b]`, in order
 * on both sides. What is the same and there only once decides first, so long lists
 * with few changes take no time.
 *
 * @param idOf the same for two items that are the same
 * @param score from 0, not related, to 1, the same
 */
export function pairUp(a, b, idOf, score) {
  const out = [];
  const between = (s, ea, r, eb) => {
    while (s < ea && r < eb && idOf(a[s]) === idOf(b[r])) out.push([s++, r++]);
    const tail = [];
    while (ea > s && eb > r && idOf(a[ea - 1]) === idOf(b[eb - 1]))
      tail.push([--ea, --eb]);
    if (s < ea && r < eb) {
      const range = { s, ea, r, eb };
      const fixed = anchors(a, b, idOf, range);
      if (fixed.length === 0) out.push(...best(a, b, score, range));
      else {
        for (const [i, j] of fixed) {
          between(s, i, r, j);
          out.push([i, j]);
          s = i + 1;
          r = j + 1;
        }
        between(s, ea, r, eb);
      }
    }
    out.push(...tail.reverse());
  };
  between(0, a.length, 0, b.length);
  return out;
}
