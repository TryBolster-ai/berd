/* Who is changing what at this moment. The editors ask before someone changes a cell, a
   paragraph or a shape, and mark it for the others.

   The first one in the list gets it. A request is granted as a whole or not at all: with
   half of it, two people would write into one cell and see different numbers. */

const RANGE = 1;
const WHOLE_SHEET = 3;

const meet = (a, b) =>
  !(b.c1 > a.c2 || b.c2 < a.c1 || b.r1 > a.r2 || b.r2 < a.r1);

/** Documents name what they lock, the other two describe it. */
const keyOf = (block) => (typeof block === "string" ? block : block.guid);

export function createLocks(kind) {
  const locks = new Map();

  const isFree = (user, block) => {
    const same = locks.get(keyOf(block));
    if (same && same.user !== user) return false;
    if (kind !== "sheet") return true;
    for (const { user: owner, block: other } of locks.values()) {
      if (owner === user || other.sheetId !== block.sheetId) continue;
      if (other.type === WHOLE_SHEET || block.type === WHOLE_SHEET)
        return false;
      const bothRanges =
        other.type === RANGE &&
        block.type === RANGE &&
        other.subType == null &&
        block.subType == null;
      if (bothRanges && meet(other.rangeOrObjectId, block.rangeOrObjectId))
        return false;
    }
    return true;
  };

  return {
    /** @returns whether they got them */
    take(user, blocks, time) {
      if (!blocks.every((block) => isFree(user, block))) return false;
      for (const block of blocks)
        locks.set(keyOf(block), { time, user, block });
      return true;
    },
    /** @returns what was let go, in the form the editor wants to hear it */
    release(user, time) {
      const gone = [];
      for (const [key, lock] of locks) {
        if (lock.user !== user) continue;
        locks.delete(key);
        gone.push({ block: lock.block, user, time, changes: null });
      }
      return gone;
    },
    all: () => Object.fromEntries(locks),
    keysOf: (blocks) => blocks.map(keyOf),
  };
}
