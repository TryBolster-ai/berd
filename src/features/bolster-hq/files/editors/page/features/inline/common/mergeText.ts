/* The name of a page and the words below a picture are each kept as one piece of text
   and not as part of the shared page. Two people can type in one at the same time, so
   what both typed is put together here. */

interface Change {
  /** What was taken out of the old text, and what came there. */
  from: number;
  to: number;
  text: string;
}

function changeOf(before: string, after: string): Change {
  const most = Math.min(before.length, after.length);
  let from = 0;
  while (from < most && before[from] === after[from]) from++;
  let end = 0;
  while (
    end < most - from &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++;
  return {
    from,
    to: before.length - end,
    text: after.slice(from, after.length - end),
  };
}

const apply = (text: string, { from, to, text: added }: Change) =>
  text.slice(0, from) + added + text.slice(to);

/**
 * What one person typed on top of what someone else saved.
 *
 * @param base the text both of them started from
 * @returns both changes, or only `mine` when they changed the same words
 */
export function mergeText(base: string, mine: string, theirs: string) {
  if (mine === theirs) return mine;
  const [my, their] = [changeOf(base, mine), changeOf(base, theirs)];
  if (their.to <= my.from) {
    const by = their.text.length - (their.to - their.from);
    return apply(theirs, { ...my, from: my.from + by, to: my.to + by });
  }
  return my.to <= their.from ? apply(theirs, my) : mine;
}

/** Where the caret belongs after the text around it changed. */
export function caretAfter(before: string, after: string, caret: number) {
  const { from, to, text } = changeOf(before, after);
  if (caret <= from) return caret;
  return caret >= to ? caret + text.length - (to - from) : from + text.length;
}
