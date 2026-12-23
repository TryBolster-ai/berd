import type { ChangedBlock, Sources } from "./pageDiff";
import type { Block } from "./pageTree";

/* Shorter text can be somewhere twice without having moved. */
const MOVED_TEXT = 4;

interface Gone {
  block: ChangedBlock;
  /** The outermost block that went with it, when it was inside one. */
  from: ChangedBlock | null;
}

/**
 * Something cut in one place and pasted in another was not written again, so it
 * shows once, where it is now. That includes text that was put in a list or a quote
 * or taken out of one, which is how bullets are made and undone.
 *
 * @param pair compares the block with how it was, as it may have changed as well
 */
export function showMoved(
  blocks: ChangedBlock[],
  sources: Sources,
  pair: (before: Block, after: Block) => ChangedBlock,
): ChangedBlock[] {
  const gone = findGone(blocks, sources);
  if (gone.size === 0) return blocks;
  const left = new Set<ChangedBlock>();
  const leave = (block: ChangedBlock) => {
    left.add(block);
    block.blocks.forEach(leave);
  };

  const visit = (list: ChangedBlock[], inNew: boolean): ChangedBlock[] =>
    list.map((block) => {
      const after = block.change === "added" && sources.get(block);
      const old =
        after &&
        keysOf(after)
          .flatMap((key) => gone.get(key) ?? [])
          .find((g) => !left.has(g.block));
      const before = old && sources.get(old.block);
      if (!after || !before) {
        // Changed in place, as `left` holds the blocks themselves.
        block.blocks = visit(block.blocks, inNew || block.change === "added");
        return block;
      }
      leave(old.block);
      const now = pair(before, after);
      // What it was put in shows as new already.
      if (inNew) return now;
      return old.from
        ? { ...now, change: "changed", was: old.from }
        : { ...now, change: "moved" };
    });
  return without(visit(blocks, false), left);
}

/** Everything that is gone, by what it can be known by again. */
function findGone(blocks: ChangedBlock[], sources: Sources) {
  const gone = new Map<string, Gone[]>();
  const visit = (list: ChangedBlock[], from: ChangedBlock | null) => {
    for (const block of list) {
      const removed = block.change === "removed";
      const source = removed && sources.get(block);
      if (source)
        for (const key of keysOf(source))
          gone.set(key, [...(gone.get(key) ?? []), { block, from }]);
      visit(block.blocks, from ?? (removed ? block : null));
    }
  };
  visit(blocks, null);
  return gone;
}

const keysOf = (block: Block) => [
  ...(block.id ? [`id:${block.id}`] : []),
  ...(block.text.trim().length >= MOVED_TEXT || isCard(block)
    ? [block.print]
    : []),
];

/** Without text, but not like any other: a picture, a file, a bookmark. */
const isCard = ({ tokens, children, look, type }: Block) =>
  !tokens && children.length === 0 && look !== JSON.stringify([type, {}]);

/** Leaves out blocks, and what is gone and held nothing else. */
const without = (
  blocks: ChangedBlock[],
  left: Set<ChangedBlock>,
): ChangedBlock[] =>
  blocks.flatMap((block) => {
    if (left.has(block)) return [];
    const inside = without(block.blocks, left);
    const emptied = block.blocks.length > 0 && inside.length === 0;
    return emptied && block.change === "removed"
      ? []
      : [{ ...block, blocks: inside }];
  });
