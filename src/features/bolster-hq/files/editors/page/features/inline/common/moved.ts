import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

/**
 * Where a place in the page is after someone else's change.
 *
 * Such a change comes as a new page in place of the old one, so ProseMirror's own
 * mapping would send every place to the end. What is the same before and after it
 * tells how far the rest moved.
 */
export function moved(
  before: ProseMirrorNode,
  after: ProseMirrorNode,
  pos: number,
): number {
  const start = before.content.findDiffStart(after.content);
  const end = before.content.findDiffEnd(after.content);
  if (start === null || !end || pos <= start) return pos;
  // The same letters around the change can count for both sides of it.
  const both = Math.max(0, start - Math.min(end.a, end.b));
  const [old, now] = [end.a + both, end.b + both];
  return pos >= old ? pos + now - old : Math.min(pos, now);
}
