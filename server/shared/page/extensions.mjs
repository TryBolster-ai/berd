import { Highlight } from "@tiptap/extension-highlight";
import { BlockMath } from "@tiptap/extension-mathematics";
import { TextAlign } from "@tiptap/extension-text-align";
import { UniqueID } from "@tiptap/extension-unique-id";
import { StarterKit } from "@tiptap/starter-kit";
import * as blocks from "./blocks.mjs";
import { Deletion, Insertion, looks, Mention, Tint } from "./inline.mjs";
import * as stock from "./stock.mjs";

export { TINTS } from "./inline.mjs";

/**
 * Goes up when a page can hold something it could not before. A browser tab that is
 * still open from before an update does not know the new block, and its editor would
 * delete it from the page for everyone, so the server asks such a tab to reload.
 *
 * Only ever add. Pages people wrote have to stay readable, so a block or setting
 * that was here once can never be renamed or removed.
 */
export const PAGE_FORMAT = 1;

/** Blocks with an id of their own, which links, comments and history point to. */
export const BLOCKS = [
  "paragraph",
  "heading",
  "bulletList",
  "orderedList",
  "listItem",
  "taskList",
  "taskItem",
  "blockquote",
  "codeBlock",
  "table",
  "image",
  "horizontalRule",
  "details",
  "callout",
  "columns",
  "column",
  "bookmark",
  "embed",
  "fileBlock",
  "pageLink",
  "database",
  "contents",
  "blockMath",
];

const LETTERS = "0123456789abcdefghijklmnopqrstuvwxyz";
/** Ten letters. A UUID in every block made long pages half as big again. */
export const newBlockId = () =>
  [...crypto.getRandomValues(new Uint8Array(10))]
    .map((n) => LETTERS[n % LETTERS.length])
    .join("");

/**
 * Everything a page can hold. The browser's editor and the server both build from
 * this list, because a page saved by one has to mean the same to the other. How a
 * block looks and behaves is added in the browser, by extending these.
 *
 * @param ids settings for the block ids, which only an editor that may write fills in
 */
export const pageExtensions = ({ ids = {} } = {}) => [
  StarterKit.configure({
    // Undo comes from Yjs, which leaves other people's changes alone.
    undoRedo: false,
    // It would add an empty line to the page just because someone opened it.
    trailingNode: false,
    paragraph: false,
    code: false,
    codeBlock: false,
    hardBreak: false,
    link: { openOnClick: false },
  }),
  stock.PageParagraph,
  stock.PageInlineCode,
  stock.PageCode,
  stock.PageBreak,
  stock.PageTable.configure({ resizable: true }),
  stock.PageRow,
  stock.PageCell,
  stock.PageHead,
  stock.PageTasks,
  stock.PageTask,
  stock.PageImage,
  stock.PageInlineMath,
  BlockMath,
  blocks.Toggle,
  blocks.ToggleTitle,
  blocks.ToggleBody,
  blocks.Callout,
  blocks.Columns,
  blocks.Column,
  blocks.Bookmark,
  blocks.Embed,
  blocks.FileBlock,
  blocks.PageLink,
  blocks.Database,
  blocks.Contents,
  Mention,
  Highlight,
  Tint,
  Insertion,
  Deletion,
  TextAlign.configure({ types: ["paragraph", "heading"] }),
  looks({
    tinted: [
      "paragraph",
      "heading",
      "listItem",
      "taskItem",
      "blockquote",
      "details",
      "tableCell",
      "tableHeader",
    ],
    indented: BLOCKS.filter(
      (b) => !["listItem", "taskItem", "column"].includes(b),
    ),
    suggested: [
      ...BLOCKS,
      "tableRow",
      "tableCell",
      "tableHeader",
      "mention",
      "inlineMath",
      "hardBreak",
    ],
  }),
  UniqueID.configure({
    attributeName: "blockId",
    types: BLOCKS,
    generateID: newBlockId,
    ...ids,
  }),
];

/** What of each block Markdown can carry. The rest, such as ids and colours, is only
    in the page itself. */
export const MARKDOWN_ATTRS = {
  heading: ["level"],
  codeBlock: ["language"],
  orderedList: ["start"],
  taskItem: ["checked"],
  image: ["src", "alt", "title"],
  callout: ["icon", "tone"],
  column: ["width"],
  details: ["level"],
  bookmark: ["url", "title", "description", "image"],
  embed: ["url", "height"],
  fileBlock: ["id", "view", "height"],
  pageLink: ["id"],
  database: ["id", "view"],
  mention: ["kind", "id", "label"],
  inlineMath: ["latex"],
  blockMath: ["latex"],
  link: ["href", "title"],
};
export const MARKDOWN_MARKS = [
  "bold",
  "italic",
  "strike",
  "underline",
  "code",
  "link",
  "highlight",
];
