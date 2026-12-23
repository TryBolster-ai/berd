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
  /** What this tab asked for and did not get. The editor goes on waiting for an answer
      with this very name, and meanwhile holds back what its person types. So it is told
      that this belongs to the one who was first, until that one lets go. */
  const refused = new Map();

  /** Who has it, or something that lies over it. */
  const ownerOf = (user, block) => {
    const same = locks.get(keyOf(block));
    if (same && same.user !== user) return same.user;
    if (kind !== "sheet") return null;
    for (const { user: owner, block: other } of locks.values()) {
      if (owner === user || other.sheetId !== block.sheetId) continue;
      if (other.type === WHOLE_SHEET || block.type === WHOLE_SHEET)
        return owner;
      const bothRanges =
        other.type === RANGE &&
        block.type === RANGE &&
        other.subType == null &&
        block.subType == null;
      if (bothRanges && meet(other.rangeOrObjectId, block.rangeOrObjectId))
        return owner;
    }
    return null;
  };

  return {
    /** @returns who was first, or null when they got them */
    take(user, blocks, time) {
      for (const block of blocks) {
        const owner = ownerOf(user, block);
        if (owner) return owner;
      }
      for (const block of blocks) {
        locks.set(keyOf(block), { time, user, block });
        refused.delete(keyOf(block));
      }
      return null;
    },
    refuse(block, owner, time) {
      if (!locks.has(keyOf(block)))
        refused.set(keyOf(block), { time, user: owner, block });
    },
    /** @returns what was let go, in the form the editor wants to hear it */
    release(user, time) {
      const gone = [];
      for (const kept of [locks, refused])
        for (const [key, lock] of kept) {
          if (lock.user !== user) continue;
          kept.delete(key);
          gone.push({ block: lock.block, user, time, changes: null });
        }
      return gone;
    },
    all: () => Object.fromEntries([...refused, ...locks]),
  };
}
