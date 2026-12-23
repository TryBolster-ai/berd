import { type Editor, useEditorState } from "@tiptap/react";
import { suggestionsIn } from "./ShowSuggestions";

/** The suggestions in a page and the one that is open, as they are now. */
export const useSuggestions = (editor: Editor) =>
  useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const { changes, active } = suggestionsIn(e);
      return { changes, active };
    },
    // Found again after every change to the page, so these are new only then.
    equalityFn: (a, b) => a?.changes === b?.changes && a?.active === b?.active,
  });
