import * as Y from "yjs";
import { FileError } from "./errors.mjs";
import { contentOf, FRAGMENT } from "./pageMerge.mjs";

/* Someone who may only comment can suggest changes in a page. Their browser sends the
   same kind of update as an editor's, and an update can hold anything, so this is
   where HQ makes sure that it holds suggestions and nothing else. */

const MARKS = ["insertion", "deletion"];

/**
 * The content of a page as if one person took back everything they suggested.
 *
 * Only theirs: they may not take away what somebody else suggested, or suggest
 * something in another person's name.
 */
function withdrawn(content, user) {
  const out = [];
  for (const { marks, ...node } of content ?? []) {
    const mark = marks?.find((m) => MARKS.includes(m.type));
    const { suggestion } = node.attrs ?? {};
    const kinds = [
      mark?.attrs.user === user && mark.type,
      suggestion?.user === user && suggestion.kind,
    ].filter(Boolean);
    if (kinds.includes("insertion")) continue;
    if (suggestion?.user === user)
      node.attrs = { ...node.attrs, suggestion: null };
    const left =
      marks?.filter((m) => m !== mark || m.attrs.user !== user) ?? [];
    const next = {
      ...node,
      marks: left,
      content: withdrawn(node.content, user),
    };
    // Text that was only split by a suggestion is one piece again.
    const last = out.at(-1);
    if (
      next.type === "text" &&
      last?.type === "text" &&
      JSON.stringify(last.marks) === JSON.stringify(next.marks)
    )
      last.text += next.text;
    else out.push(next);
  }
  return out;
}

const without = (doc, user) => JSON.stringify(withdrawn(doc.content, user));

/** Reading a page quietly drops what no page can hold, so this counts what is there
    before and after. */
function sizeOf(node) {
  if (node instanceof Y.XmlText) return node.length;
  let size = 1;
  for (const child of node.toArray()) size += sizeOf(child);
  return size;
}

/**
 * Applies an update from someone who may only suggest. Throws when it does anything
 * else, and then `ydoc` has to be thrown away.
 */
export function applySuggestion(ydoc, update, user) {
  const refuse = () => {
    throw new FileError(
      "You can suggest changes to this page, not make them",
      403,
    );
  };
  const fragment = ydoc.getXmlFragment(FRAGMENT);
  const before = without(contentOf(ydoc), user);
  Y.applyUpdate(ydoc, update);
  // A browser writes in the page and nowhere else.
  if ([...ydoc.share.keys()].some((key) => key !== FRAGMENT)) refuse();
  // Yjs keeps what builds on a change it does not have yet, and adds it to the page
  // when that arrives, which nobody would look at then.
  const { pendingStructs, pendingDs } = ydoc.store;
  if (pendingStructs || pendingDs) refuse();
  const size = sizeOf(fragment);
  const after = without(contentOf(ydoc), user);
  if (sizeOf(fragment) !== size || before !== after) refuse();
}
