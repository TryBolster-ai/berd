/** Characters kept in memory, for all products together. */
const MOST_KEPT = 40_000_000;

const kept = new Map();
let size = 0;

function keep(sha, text) {
  kept.set(sha, text);
  size += text.length;
  // The one not used for longest goes first.
  for (const [old, { length }] of kept) {
    if (size <= MOST_KEPT) break;
    kept.delete(old);
    size -= length;
  }
}

/**
 * The text of many files by their blob ids, asking GitHub only for those not read
 * lately. A blob id stands for one exact content, so what is kept is never out of date,
 * and the next commit needs only the files that changed.
 */
export async function textsOf(github, shas) {
  const found = new Map();
  const missing = [];
  for (const sha of new Set(shas)) {
    const text = kept.get(sha);
    if (text === undefined) missing.push(sha);
    else {
      kept.delete(sha);
      kept.set(sha, text);
      found.set(sha, text);
    }
  }
  if (missing.length)
    for (const [sha, text] of await github.texts(missing)) {
      keep(sha, text);
      found.set(sha, text);
    }
  return found;
}
