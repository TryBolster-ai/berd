import type { Fragment, Node } from "@tiptap/pm/model";
import { blendBlocks } from "./blendBlocks";
import { blendColumns } from "./blendColumns";
import { type At, blendText } from "./blendText";
import { pieceOf } from "./piece";
import { isOwn, looksSame, type Proposing } from "./proposing";

/**
 * A block as it was, with what changed in it proposed. Null when that cannot be said
 * inside it, and the block as a whole has to be replaced.
 *
 * @param inOwn it is in a block this person proposed, where everything is theirs
 */
export function blend(
  before: Node,
  after: Node,
  at: At,
  how: Proposing,
  inOwn = false,
): Node | null {
  if (before.eq(after)) {
    how.track.add(at.after, after.nodeSize, at.out);
    return before;
  }
  if (!looksSame(before, after) || before.isLeaf) return null;
  const own = inOwn || isOwn(pieceOf(before), how);
  return how.track.try(() => {
    const content = blendContent(before, after, at, how, own);
    if (!content || !before.type.validContent(content)) return null;
    const out = before.copy(content);
    // The places right before and after the block itself.
    how.track.add(at.after, 0, at.out);
    how.track.add(at.after + after.nodeSize, 0, at.out + out.nodeSize);
    return out;
  });
}

function blendContent(
  before: Node,
  after: Node,
  at: At,
  how: Proposing,
  own: boolean,
): Fragment | null {
  if (before.isTextblock) return blendText(before, after, at, how, own);
  const columns =
    before.type.name === "table" && blendColumns(before, after, at, how, own);
  return columns || blendBlocks(before, after, at, how, own);
}
