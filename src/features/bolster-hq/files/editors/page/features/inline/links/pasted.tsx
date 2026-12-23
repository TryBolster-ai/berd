import type { Editor, Range } from "@tiptap/core";
import type { ReactNode } from "react";
import {
  FaIcon,
  type FaIconName,
} from "@/features/bolster-hq/components/FaIcon";
import { FileIcon } from "@/features/bolster-hq/files/FileIcon";
import { fileOf } from "@/features/bolster-hq/files/useFiles";
import { putBlock } from "../common/blocks";
import { embedFor } from "../common/embeds";
import { heldRange, holdText } from "../common/held";
import { readWebCard } from "../common/web";
import { insertMention, mentionOfFile } from "../mentions/mentions";
import { hqPlace } from "./addresses";
import { linkState } from "./linkState";

/* What an address can become once it was pasted. It is a plain link already, so
   whoever just goes on writing has what they pasted. */

export interface PasteChoice {
  key: string;
  label: string;
  icon: ReactNode;
  run: (editor: Editor, range: Range) => void;
}

const icon = (name: FaIconName) => (
  <FaIcon name={name} className="h-4 w-4 shrink-0" />
);

/** The file on a line of its own, in place of the address. */
const asCard =
  (type: "pageLink" | "fileBlock", attrs: Record<string, unknown>) =>
  (editor: Editor, range: Range) => {
    editor.chain().focus().deleteRange(range).run();
    putBlock(editor, { type, attrs }, range.from);
  };

export function choicesFor(url: string): PasteChoice[] {
  const place = hqPlace(url);
  const file = place && fileOf(place.fileId);
  if (file)
    return [
      {
        key: "mention",
        label: file.title || "Untitled",
        icon: <FileIcon file={file} className="h-4 w-4" />,
        run: (editor, range) =>
          insertMention(editor, range, mentionOfFile(file)),
      },
      {
        key: "card",
        label: file.kind === "page" ? "Page on its own line" : "File card",
        icon: icon("file"),
        run:
          file.kind === "page"
            ? asCard("pageLink", { id: file.id })
            : asCard("fileBlock", { id: file.id, view: "card" }),
      },
    ];
  if (place) return [];
  return [
    {
      key: "title",
      label: "Title of the website",
      icon: icon("textFormat"),
      run: (editor, range) => void nameLink(editor, range, url),
    },
    {
      key: "bookmark",
      label: "Bookmark",
      icon: icon("bookmark"),
      run: (editor, range) => editor.commands.putBookmark(url, range),
    },
    ...(embedFor(url)
      ? [
          {
            key: "embed",
            label: "Embed",
            icon: icon("codeBlock"),
            run: (editor: Editor, range: Range) =>
              editor.commands.putEmbed(url, range),
          },
        ]
      : []),
  ];
}

/** Shows the title of the website instead of its address. */
async function nameLink(editor: Editor, range: Range, url: string) {
  holdText(editor, range);
  editor.commands.focus();
  const card = await readWebCard(url).catch(() => null);
  if (editor.isDestroyed) return;
  const now = heldRange(editor);
  holdText(editor, null);
  const { doc, schema, tr } = editor.state;
  // They may have changed it themselves meanwhile.
  if (!card?.title || !now || doc.textBetween(now.from, now.to) !== url) return;
  const link = schema.marks.link.create({ href: url });
  editor.view.dispatch(
    tr.replaceWith(now.from, now.to, schema.text(card.title, [link])),
  );
}

export const offerChoices = (editor: Editor, url: string, range: Range) => {
  if (choicesFor(url).length === 0) return;
  holdText(editor, range);
  linkState.set(editor, { pasted: { url, active: -1 } });
};

export const closeChoices = (editor: Editor) => {
  if (!linkState.get(editor).pasted) return;
  linkState.set(editor, { pasted: null });
  holdText(editor, null);
};

export function choose(editor: Editor, index: number) {
  const { pasted } = linkState.get(editor);
  const choice = pasted && choicesFor(pasted.url)[index];
  const range = heldRange(editor);
  closeChoices(editor);
  if (choice && range) choice.run(editor, range);
}
