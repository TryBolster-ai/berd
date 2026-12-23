import { Extension } from "@tiptap/core";
import {
  Fragment,
  type ResolvedPos,
  type Schema,
  Slice,
} from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { fitCell } from "./tables";

/** What is typed here would look like this. A link ends where it ends. */
const looksAt = ($at: ResolvedPos) =>
  $at.marks().filter((mark) => mark.type.name !== "link");

/** Text without a look of its own, one block for each line. */
export const plainSlice = (text: string, schema: Schema, $at: ResolvedPos) =>
  new Slice(
    Fragment.from(
      text
        .replace(/\r\n?/g, "\n")
        .split(/\n+/)
        .map((line) =>
          schema.nodes.paragraph.create(
            null,
            line ? schema.text(line, looksAt($at)) : null,
          ),
        ),
    ),
    1,
    1,
  );

/**
 * Mod+Shift+V pastes the words alone. An address stays words too, where it used to
 * become a link that asked what else it should be, so this comes before the links.
 */
export const PlainPaste = Extension.create({
  name: "plainPaste",
  priority: 950,
  addProseMirrorPlugins: () => {
    // A paste does not say which keys were held.
    let isShift = false;
    const watch = (_view: unknown, event: KeyboardEvent) => {
      // Shift+Insert is an ordinary paste on Windows.
      isShift = event.shiftKey && event.key !== "Insert";
      return false;
    };
    return [
      new Plugin({
        props: {
          handleDOMEvents: { keydown: watch, keyup: watch },
          handlePaste({ state, dispatch }, event) {
            const { $from } = state.selection;
            const text = event.clipboardData?.getData("text/plain");
            if (!isShift || !text || $from.parent.type.spec.code) return false;
            const slice = plainSlice(text, state.schema, $from);
            dispatch(
              state.tr
                .replaceSelection(fitCell(slice, $from))
                .scrollIntoView()
                .setMeta("paste", true)
                // TipTap would make links of the addresses in several lines.
                .setMeta("preventAutolink", true),
            );
            return true;
          },
        },
      }),
    ];
  },
});
