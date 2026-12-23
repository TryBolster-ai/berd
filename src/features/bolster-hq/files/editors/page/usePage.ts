import { pageToMarkdown } from "@hq-shared/page/format.mjs";
import { Editor } from "@tiptap/core";
import { useEffect, useRef, useState } from "react";
import { openFileActions } from "../../screen/useOpenFile";
import { canDo, type HqFile } from "../../types";
import { fileOf } from "../../useFiles";
import { positionOf } from "./carets";
import { editorExtensions } from "./extensions";
import { lightUp } from "./features/blocks/spots";
import type { OpenPage } from "./features/types";
import { anchorOf, isPageAnchor, type Range, rangeOf } from "./places";
import { offerWords } from "./sync/offerWords";
import { syncPage } from "./sync/pageSync";

export type PageState =
  | { is: "opening" }
  | { is: "open"; editor: Editor; page: OpenPage }
  | { is: "failed"; problem: string }
  /** HQ was updated and this tab does not know something in the page. */
  | { is: "outdated" };

const reveal = (editor: Editor, { from, to }: Range) => {
  const { node } = editor.view.domAtPos(from);
  const el = node instanceof Element ? node : node.parentElement;
  el?.scrollIntoView({ block: "center", behavior: "smooth" });
  if (editor.isEditable) editor.commands.setTextSelection({ from: to, to });
  const block = el?.closest("[data-blockid]") ?? el;
  if (block) lightUp(block);
};

/**
 * Opens a page in an editor that stays the same in every tab that has it open.
 *
 * One editor for as long as the page is open: undo is lost with the editor, so it is
 * only made again when the page or what they may do with it changes.
 *
 * Someone who may only comment writes in it too. What they write is a suggestion, and
 * HQ takes nothing else from them, see features/together/suggesting.
 */
export function usePage(file: HqFile, readOnly: boolean): PageState {
  const { id } = file;
  const mayWrite = !readOnly || (!file.trashed && canDo(file, "commenter"));
  const [state, setState] = useState<PageState>({ is: "opening" });
  // Read when it is needed, as a new name is no reason for a new editor.
  const latest = useRef(file);
  latest.current = file;

  useEffect(() => {
    let editor: Editor | null = null;
    let unregister = () => {};
    let left = false;
    setState({ is: "opening" });

    const page: OpenPage = {
      id,
      readOnly: !mayWrite,
      file: () => fileOf(id) ?? latest.current,
    };
    const sync = syncPage(id, {
      canWrite: mayWrite,
      tell: (save, problem) => {
        if (!left) openFileActions.setSave(save, problem);
      },
      onLost: (doc, err) => offerWords(latest.current, doc, err),
    });

    sync.ready.then(
      () => {
        if (left) return;
        const made = new Editor({
          extensions: editorExtensions(page, sync.doc),
          editable: mayWrite,
          /* Without this, an editor that does not know a block removes it from the page,
             for everyone. */
          enableContentCheck: true,
          onContentError: () => {
            made.setEditable(false);
            setState({ is: "outdated" });
          },
          editorProps: {
            attributes: {
              class: "b-page",
              "aria-label": "Page",
              role: "textbox",
            },
          },
        });
        editor = made;
        unregister = openFileActions.register({
          selection: () => {
            const { from, to, empty } = made.state.selection;
            const anchor = empty ? null : anchorOf(made.state, { from, to });
            return anchor && { text: anchor.quote, anchor };
          },
          goTo: (anchor) => {
            const range = isPageAnchor(anchor) && rangeOf(made.state, anchor);
            if (range) reveal(made, range);
          },
          follow: (visitor) => {
            const at = positionOf(made.state, visitor);
            if (at) reveal(made, { from: at.head, to: at.head });
          },
          focus: () => made.view.focus(),
          read: async () => pageToMarkdown(made.getJSON()),
          flush: sync.flush,
        });
        setState((now) =>
          now.is === "outdated" ? now : { is: "open", editor: made, page },
        );
      },
      (err: Error) => {
        if (!left) setState({ is: "failed", problem: err.message });
      },
    );

    return () => {
      left = true;
      unregister();
      editor?.destroy();
      sync.close();
    };
  }, [id, mayWrite]);

  return state;
}
