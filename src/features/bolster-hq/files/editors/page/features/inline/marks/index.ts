import { type AnyExtension, Extension, InputRule } from "@tiptap/core";
import type { PageFeature } from "../../types";
import { withSigns } from "./signs";
import { repeatTint } from "./tints";
import "./marks.css";

/* Bold, italic, underline and code come with the shared blocks. This adds what Notion
   has besides, and is careful with the signs that make them. */

const Marks = Extension.create({
  name: "pageMarks",
  addInputRules() {
    return [
      // Not after another "-", which is a line or an arrow someone draws.
      new InputRule({
        find: /(?:^|[^-])->$/,
        handler: ({ state, range, match }) => {
          const start = range.from + match[0].length - "->".length;
          state.tr.insertText("→", start, range.to);
        },
      }),
    ];
  },
  addKeyboardShortcuts() {
    return { "Mod-Shift-h": () => repeatTint(this.editor) };
  },
});

export const marks: PageFeature = {
  extend: {
    starterKit: (kit) =>
      kit.extend({
        addExtensions() {
          const own: AnyExtension[] = this.parent?.() ?? [];
          return own.map(withSigns);
        },
      }),
    // The same keys give the last colour here, a highlight being one of them.
    highlight: (extension) =>
      withSigns(extension).extend({ addKeyboardShortcuts: () => ({}) }),
  },
  extensions: (page) => (page.readOnly ? [] : [Marks]),
};
