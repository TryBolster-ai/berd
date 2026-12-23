import { markdownToPage, pageToMarkdown } from "@hq-shared/page/format.mjs";
import type { Editor } from "@tiptap/core";
import * as Y from "yjs";
import { open } from "./blocksPage";

/* Pages for the tests of text, links, pasting and media. They are written and read as
 * Markdown, which says what someone sees better than the blocks themselves. */

// Not in jsdom. The editor makes one to paste text that came another way.
globalThis.ClipboardEvent ??= class extends Event {
  clipboardData = null;
};

export function openWith(markdown: string, shared?: Y.Doc): Editor {
  const editor = open("", shared);
  if (markdown) editor.commands.setContent(markdownToPage(markdown));
  return editor;
}

export const textOf = (editor: Editor) => pageToMarkdown(editor.getJSON());

/** The same page open for two people, who see each other's changes at once. */
export function openForTwo(markdown: string) {
  const [mine, theirs] = [new Y.Doc(), new Y.Doc()];
  const send = (to: Y.Doc) => (update: Uint8Array, origin: unknown) => {
    if (origin !== "network") Y.applyUpdate(to, update, "network");
  };
  mine.on("update", send(theirs));
  theirs.on("update", send(mine));
  const me = openWith(markdown, mine);
  return { me, them: openWith("", theirs) };
}

/** Puts the caret in front of these words, or selects them. */
export function goTo(editor: Editor, words: string, select = false) {
  let at = -1;
  editor.state.doc.descendants((node, pos) => {
    const index = node.isTextblock ? node.textContent.indexOf(words) : -1;
    if (at < 0 && index >= 0) at = pos + 1 + index;
  });
  if (at < 0) throw new Error(`No "${words}" in the page`);
  editor.commands.setTextSelection(
    select ? { from: at, to: at + words.length } : at,
  );
}

/** Pastes as a browser does it. */
export function paste(
  editor: Editor,
  data: Record<string, string>,
  files: File[] = [],
) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      getData: (type: string) => data[type] ?? "",
      types: Object.keys(data),
      files,
      items: [],
    },
  });
  editor.view.dom.dispatchEvent(event);
}
