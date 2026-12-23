import { Extension } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import type { PageFeature } from "../../types";
import { startSuggest } from "../suggest/suggest";
import { MentionCalendar } from "./MentionCalendar";
import { mentionView } from "./mentionView";
import { insertToday } from "./mentions";
import "./mentions.css";

/** Enter on a chosen mention does what a click does. */
const MentionKeys = Extension.create({
  name: "mentionKeys",
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { selection } = this.editor.state;
        if (
          !(selection instanceof NodeSelection) ||
          selection.node.type.name !== "mention"
        )
          return false;
        const dom = this.editor.view.nodeDOM(selection.from);
        if (dom instanceof HTMLElement) dom.click();
        return true;
      },
    };
  },
});

export const mentions: PageFeature = {
  extend: {
    mention: (extension, page) =>
      extension.extend({ addNodeView: () => mentionView(page) }),
  },
  extensions: () => [MentionKeys],
  Overlay: MentionCalendar,
  slash: [
    {
      key: "mention-person",
      label: "Mention a person",
      detail: "They get a notice",
      icon: "at",
      group: "In the text",
      aliases: ["person", "people", "someone", "@"],
      typed: "@",
      run: (editor) => startSuggest(editor, "@"),
    },
    {
      key: "mention-page",
      label: "Link to a page",
      detail: "A page or any other file",
      icon: "fileText",
      group: "In the text",
      // Not "page" or "file", which are blocks of their own.
      aliases: ["reference", "mention a page", "[["],
      typed: "[[",
      run: (editor) => startSuggest(editor, "[["),
    },
    {
      key: "date",
      label: "Date",
      detail: "Today, to change with a click",
      icon: "calendar",
      group: "In the text",
      aliases: ["today", "day", "tomorrow", "calendar"],
      run: (editor) => insertToday(editor),
    },
  ],
};
