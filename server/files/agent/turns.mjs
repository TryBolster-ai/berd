/**
 * One thing at a time for each key, in the order they were asked for.
 *
 * A chat is saved as a whole. Without this, a question from one tab and an undo from
 * another at the same moment would each save the chat without what the other did, and
 * an undo clicked twice would be done twice.
 */
export function createTurns() {
  const last = new Map();
  return (key, work) => {
    const run = (last.get(key) ?? Promise.resolve()).then(work);
    const settled = run.catch(() => {});
    last.set(key, settled);
    void settled.then(() => {
      if (last.get(key) === settled) last.delete(key);
    });
    return run;
  };
}
