import { NodeSelection, Plugin, TextSelection } from "@tiptap/pm/state";

/** Typing while a picture or a card is selected goes on a line below it. The editor
    would otherwise put the letter in place of it, and one stray key after looking at a
    picture would take the picture away. Backspace is there for that. */
export const typeBelow = () =>
  new Plugin({
    props: {
      handleTextInput(view, _from, _to, text) {
        const { selection, schema, tr } = view.state;
        if (!(selection instanceof NodeSelection)) return false;
        const { node, $to } = selection;
        const { paragraph } = schema.nodes;
        const isCard = node.isBlock && node.isAtom;
        if (
          !isCard ||
          !$to.parent.canReplaceWith($to.index(), $to.index(), paragraph)
        )
          return false;
        tr.insert($to.pos, paragraph.create(null, schema.text(text)));
        tr.setSelection(
          TextSelection.create(tr.doc, $to.pos + 1 + text.length),
        );
        view.dispatch(tr.scrollIntoView());
        return true;
      },
    },
  });
