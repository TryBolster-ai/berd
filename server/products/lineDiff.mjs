/* The lines a change adds and removes, for the agent that reviews it. Before a pull
   request exists there is no GitHub to ask. */

/** Above this many comparisons a rewritten part is shown whole, not line by line. */
const MOST = 4_000_000;
const CONTEXT = 3;
const MOST_READ = 250_000;

/** What follows the last line break is a line only when something is there. */
const linesOf = (text) =>
  text
    .replace(/\n$/, "")
    .split("\n")
    .slice(text ? 0 : 1);

/** Each line with "+", "-" or " " in front of it. */
export function lineDiff(before, after) {
  const a = linesOf(before);
  const b = linesOf(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  const same = (lines) => lines.map((line) => ` ${line}`);
  return [
    ...same(a.slice(0, start)),
    ...middle(a.slice(start, a.length - end), b.slice(start, b.length - end)),
    ...same(end ? a.slice(-end) : []),
  ];
}

function middle(a, b) {
  const whole = () => [...a.map((l) => `-${l}`), ...b.map((l) => `+${l}`)];
  if (!a.length || !b.length || a.length * b.length > MOST) return whole();
  // The longest run of lines both have, counted from the end.
  const width = b.length + 1;
  const longest = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      longest[i * width + j] =
        a[i] === b[j]
          ? longest[(i + 1) * width + j + 1] + 1
          : Math.max(longest[(i + 1) * width + j], longest[i * width + j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push(` ${a[i++]}`);
      j++;
    } else if (longest[(i + 1) * width + j] >= longest[i * width + j + 1])
      out.push(`-${a[i++]}`);
    else out.push(`+${b[j++]}`);
  }
  while (i < a.length) out.push(`-${a[i++]}`);
  while (j < b.length) out.push(`+${b[j++]}`);
  return out;
}

/** As much of a diff as an agent can read next to everything else it is given. It is
    told when there is more, so that it does not take the part for the whole. */
export const readable = (diff) =>
  diff.length > MOST_READ
    ? `${diff.slice(0, MOST_READ)}\n(the rest is too long to show)`
    : diff;

/** The diff as people know it, with a few lines around each change. */
export function showDiff(path, before, after) {
  const lines = lineDiff(before, after);
  const near = new Set();
  lines.forEach((line, i) => {
    if (line[0] === " ") return;
    for (let n = i - CONTEXT; n <= i + CONTEXT; n++) near.add(n);
  });
  const out = [`--- ${path}${before === "" ? " (new)" : ""}`];
  let gap = false;
  lines.forEach((line, i) => {
    if (near.has(i)) {
      if (gap) out.push("…");
      out.push(line);
    }
    gap = !near.has(i) && out.length > 1;
  });
  return out.join("\n");
}
