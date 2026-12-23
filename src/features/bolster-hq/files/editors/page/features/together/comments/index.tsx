import { Extension } from "@tiptap/core";
import { ToolButton } from "../../../../../../chat/FormatBar";
import { keyName } from "../../../../../drive/keyNames";
import type { OpenPage, PageFeature } from "../../types";
import { CommentLayer } from "./CommentLayer";
import { CommentMarks } from "./commentMarks";
import { blockRange, mayComment, startComment } from "./startComment";
import "./comments.css";

const KEYS = "Mod+Shift+M";

const CommentKeys = (page: OpenPage) =>
  Extension.create({
    name: "commentKeys",
    addKeyboardShortcuts: () => ({
      "Mod-Shift-m": ({ editor }) => startComment(editor, page),
    }),
  });

/** Comments on text and on blocks. They are written and read in the panel. */
export const comments: PageFeature = {
  extensions: (page) => [CommentMarks, CommentKeys(page)],
  blockMenu: ({ editor, page, pos }) =>
    mayComment(page)
      ? [
          {
            label: "Comment",
            icon: "message",
            keys: keyName(KEYS),
            onSelect: () =>
              void startComment(
                editor,
                page,
                blockRange(editor.state, pos) ?? undefined,
              ),
          },
        ]
      : [],
  Tools: ({ editor, page }) =>
    mayComment(page) ? (
      <ToolButton
        icon="message"
        label="Comment"
        shortcut={keyName(KEYS)}
        onClick={() => void startComment(editor, page)}
      />
    ) : null,
  Overlay: CommentLayer,
};
