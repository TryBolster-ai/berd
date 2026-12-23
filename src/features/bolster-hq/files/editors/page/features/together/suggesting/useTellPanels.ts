import type { Editor } from "@tiptap/core";
import { useEffect } from "react";
import type { OpenPage } from "../../types";
import type { Change } from "./changes";
import { backToText } from "../backToText";
import { usePageSuggestions } from "./pageSuggestions";
import { chooseSuggestion, settleSuggestions } from "./ShowSuggestions";

/** Lets the panels know what is suggested. Only the page itself does this, and not an
    earlier version of it or a preview, which have no bar. */
export function useTellPanels(
  editor: Editor,
  page: OpenPage,
  changes: Change[],
) {
  useEffect(() => {
    usePageSuggestions.setState({
      [page.id]: {
        changes,
        show: (change) => chooseSuggestion(editor, change),
        settle: (accept, which) => {
          settleSuggestions(editor, accept, which);
          backToText(editor);
        },
      },
    });
  }, [editor, page, changes]);
  useEffect(
    () => () => usePageSuggestions.setState({ [page.id]: undefined }),
    [page],
  );
}
