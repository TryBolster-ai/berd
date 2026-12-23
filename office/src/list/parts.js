/* A large change, such as a long text that somebody pastes, comes in several parts, and
   each is an entry of its own in the list.

   Whoever sends them can be gone before the last one: the browser closes, or a computer
   goes to sleep. An editor that has got the first part waits for the rest, for good. It
   shows the half, sends nothing any more and saves nothing. So the parts are kept here, and
   an editor gets them when they are all there. When the rest cannot come any more, the
   change counts for nobody, and whoever began it hears that and loads the file again. As
   everybody works this out from the same list, all come to the same answer. */

const isText = (value) => typeof value === "string";

export function createParts() {
  /** One at a time: only one tab may write at any moment. */
  let begun = null;

  return {
    /** @returns {{cut, changes}} what has come up to now, or null when its beginning is
        not there any more. Throws for what no editor sends. */
    add(clientId, { start, end, cut, changes }) {
      if (!Array.isArray(changes) || !changes.every(isText))
        throw new Error(`${clientId} sent something that is no change`);
      if (start) begun = { clientId, cut, changes: [] };
      // Somebody else has gone on.
      else if (begun?.clientId !== clientId) begun = null;
      if (!begun) return null;
      begun.changes = begun.changes.concat(changes);
      const all = begun;
      if (end) begun = null;
      return all;
    },
    leave(clientId) {
      if (begun?.clientId === clientId) begun = null;
    },
  };
}
