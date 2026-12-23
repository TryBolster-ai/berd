import type { AnyExtension, Extensions } from "@tiptap/core";
import type { PageFeature } from "../../types";

/* TipTap's own blocks come with keys and typing rules that differ from Notion's: ">" is
   a quote there and Tab does nothing in a paragraph. All of them are taken away here
   and done in one place, because two that answer the same key get in each other's way. */

const BLOCKS = new Set([
  "heading",
  "bulletList",
  "orderedList",
  "listItem",
  "blockquote",
  "horizontalRule",
]);

const quiet = (extension: AnyExtension): AnyExtension =>
  extension.extend({
    addKeyboardShortcuts: () => ({}),
    addInputRules: () => [],
    // Lists bring keys for Backspace along as extensions of their own.
    addExtensions: () => [],
  });

const quietKit = (kit: AnyExtension): AnyExtension =>
  kit.extend({
    addExtensions() {
      const all: Extensions = this.parent?.() ?? [];
      return all
        .filter((e) => e.name !== "listKeymap")
        .map((e) => {
          if (BLOCKS.has(e.name)) return quiet(e);
          return e.name === "dropCursor"
            ? e.configure({ class: "b-drop-cursor", color: false, width: 3 })
            : e;
        });
    },
  });

export const base: PageFeature = {
  extend: {
    starterKit: quietKit,
    paragraph: quiet,
    codeBlock: quiet,
    taskList: quiet,
    taskItem: quiet,
    details: (e) => quiet(e).extend({ addProseMirrorPlugins: () => [] }),
    detailsContent: (e) => quiet(e).extend({ addNodeView: null }),
  },
};
