import { ModError } from "../errors.mjs";

/**
 * Whose server code runs next.
 *
 * Only a few run at a time: each takes a thread and up to 64 MB, on the machine
 * that also answers everyone's messages. A `lane` is whoever would otherwise get
 * in the way of others: one mod, or all drafts of one person. Each lane gets a
 * share of the places, free places go to the lanes in turn, and one place is
 * always left for published mods. It used to be a single line, where one draft
 * that called itself in a loop kept every mod in the company waiting.
 */
export function createTurns({
  atOnce = 4,
  perLane = 2,
  forDrafts = atOnce - 1,
  // A published mod's pages all ask at once when everyone's HQ loads a new version.
  mayWait = 50,
  draftsMayWait = 10,
} = {}) {
  /** Lanes with someone waiting. The one that waited longest for a turn is first. */
  const waiting = new Map();
  const running = new Map();
  let total = 0;
  let drafts = 0;

  const fits = (lane, isDraft) =>
    total < atOnce &&
    (running.get(lane) ?? 0) < perLane &&
    (!isDraft || drafts < forDrafts);

  const enter = (lane, isDraft) => {
    total += 1;
    if (isDraft) drafts += 1;
    running.set(lane, (running.get(lane) ?? 0) + 1);
    let left = false;
    return () => {
      if (left) return;
      left = true;
      total -= 1;
      if (isDraft) drafts -= 1;
      if (running.get(lane) === 1) running.delete(lane);
      else running.set(lane, running.get(lane) - 1);
      next();
    };
  };

  const next = () => {
    for (const [lane, { isDraft, line }] of waiting) {
      if (!fits(lane, isDraft)) continue;
      const start = line.shift();
      waiting.delete(lane);
      if (line.length) waiting.set(lane, { isDraft, line });
      start(enter(lane, isDraft));
      return next();
    }
  };

  /**
   * Resolves with a function to call when done. Throws when too many of the same
   * lane are waiting already.
   */
  return async function takeTurn(lane, { isDraft = false } = {}) {
    const mine = waiting.get(lane) ?? { isDraft, line: [] };
    if (mine.line.length === 0 && fits(lane, isDraft))
      return enter(lane, isDraft);
    if (mine.line.length >= (isDraft ? draftsMayWait : mayWait))
      throw new ModError("This mod is busy. Try again in a moment", 503);
    return new Promise((resolve) => {
      mine.line.push(resolve);
      waiting.set(lane, mine);
    });
  };
}
