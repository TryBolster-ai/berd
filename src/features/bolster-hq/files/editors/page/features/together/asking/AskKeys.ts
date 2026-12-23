import { type Editor, Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { goToAgent } from "../../../../../panels/agent/useAgentHere";
import { wholeUnits } from "../../blocks/select/chosen";
import type { OpenPage } from "../../types";
import { rangeOfAbout, unitsOfAbout } from "./about";
import { askingOf, closeAsking, openAsking } from "./asking";

/** An empty line of ordinary text, as in Notion. In a title, a table or code a space
    is only a space. */
function onEmptyLine({ state }: Editor) {
  const { $from, empty } = state.selection;
  return (
    empty &&
    $from.parent.type.name === "paragraph" &&
    $from.parent.content.size === 0 &&
    !$from.node(-1).type.spec.tableRole
  );
}

/** The keys that open the agent's box, and what lights up the text it is about. */
export const AskKeys = (page: OpenPage) =>
  Extension.create({
    name: "asking",
    addKeyboardShortcuts: () => ({
      Space: ({ editor }) => onEmptyLine(editor) && openAsking(editor, page),
      // About what is selected here, and about the page as a whole in the chat.
      "Mod-j": ({ editor }) => {
        if (editor.state.selection.empty || !openAsking(editor, page))
          goToAgent();
        return true;
      },
    }),
    onDestroy() {
      closeAsking(this.editor);
    },
    addProseMirrorPlugins() {
      const { editor } = this;
      return [
        new Plugin({
          props: {
            decorations(state) {
              const { about } = askingOf(editor);
              const range = about && rangeOfAbout(state, about);
              // Blocks that are selected are lit up already.
              if (!about || !range || wholeUnits(state).length > 0) return null;
              if (about.is === "text")
                return DecorationSet.create(state.doc, [
                  Decoration.inline(range.from, range.to, {
                    class: "b-held-text",
                  }),
                ]);
              return DecorationSet.create(
                state.doc,
                unitsOfAbout(state, about).map(({ node, pos }) =>
                  Decoration.node(pos, pos + node.nodeSize, {
                    class: "b-ask-block",
                  }),
                ),
              );
            },
          },
        }),
      ];
    },
  });
