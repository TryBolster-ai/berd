import {
  defaultDeleteFilter,
  defaultProtectedNodes,
  ySyncPluginKey,
} from "@tiptap/y-tiptap";
import * as Y from "yjs";

/** Blocks whose parts only work together. A toggle without its first line, or a row of a
    table with a cell missing, is not a block any more, and would go as a whole. */
const NEEDS_ITS_PARTS = [
  "details",
  "tableRow",
  "columns",
  "listItem",
  "taskItem",
];

/** Whether anything in it was put there by someone else, or in another tab. */
function hasOthers(
  // biome-ignore lint/suspicious/noExplicitAny: what a Yjs type tells of is no matter here
  type: Y.AbstractType<any>,
  me: number,
): boolean {
  for (let item = type._start; item; item = item.right) {
    if (item.deleted || !item.countable) continue;
    if (item.id.client !== me) return true;
    if (item.content instanceof Y.ContentType)
      if (hasOthers(item.content.type, me)) return true;
  }
  return false;
}

/**
 * Undo for what one person does in a page.
 *
 * To undo a new block is to delete it, and everything in it goes along. So one person
 * who took back the heading, list or table they had made also deleted what a colleague
 * had written there since. Only a plain paragraph was safe from that. Now undo takes out
 * one's own words, and a block stays for as long as it holds somebody else's.
 */
export class OwnUndo extends Y.UndoManager {
  /** What there was to take back when it began. Yjs does not say which step it is at. */
  #steps: Y.UndoManager["undoStack"] = [];

  constructor(doc: Y.Doc) {
    super(doc.getXmlFragment("default"), {
      // The same as the editor's own, apart from the filter.
      trackedOrigins: new Set([ySyncPluginKey]),
      captureTransaction: (tr) => tr.meta.get("addToHistory") !== false,
      deleteFilter: (item) => this.#mayGo(item),
    });
  }

  undo() {
    this.#steps = [...this.undoStack];
    return super.undo();
  }
  redo() {
    this.#steps = [...this.redoStack];
    return super.redo();
  }

  #mayGo(item: Y.Item) {
    if (!(item.content instanceof Y.ContentType)) return true;
    return (
      defaultDeleteFilter(item, defaultProtectedNodes) &&
      !hasOthers(item.content.type, this.doc.clientID) &&
      !this.#isNeeded(item)
    );
  }

  /** Whether it is, at any depth, in a block that would go with it but has to stay. */
  #isNeeded(item: Y.Item) {
    const stack = this.undoing ? this.undoStack : this.redoStack;
    // The step it is at was just taken from the end.
    const step = this.#steps[stack.length];
    let { parent } = item;
    while (parent instanceof Y.XmlElement && parent._item) {
      if (
        NEEDS_ITS_PARTS.includes(parent.nodeName) &&
        Y.isDeleted(step.insertions, parent._item.id) &&
        hasOthers(parent, this.doc.clientID)
      )
        return true;
      parent = parent._item.parent;
    }
    return false;
  }
}
