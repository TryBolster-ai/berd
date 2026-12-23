import { type Editor, Extension } from "@tiptap/core";
import {
  Fragment,
  type Node as ProseMirrorNode,
  type ResolvedPos,
  type Schema,
  Slice,
} from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { blobPictures } from "./blobPictures";
import { pasteOutside, pasteOwn } from "./blocks";
import { cleanHtml, OURS } from "./clean";
import { copySerializer, copyText } from "./copy";
import { insert } from "./insert";
import { isMarkdown, markdownSlice } from "./markdown";
import { plainSlice } from "./plain";
import { cellsSlice, fitCell, isInCell, readCells } from "./tables";

/* What happens to what someone pastes. The order matters, because a clipboard often
   holds the same thing in several forms: Excel adds a picture of the cells, and a code
   editor adds HTML with its colours. */

/** HTML that only holds the lines of some text, as terminals and note apps make it.
    The text itself says more then. */
const isBareHtml = (html: string) =>
  !/<(p|h[1-6]|ul|ol|table|a|b|strong|em|i|img|blockquote|code|details)[\s>]/i.test(
    html,
  );

/** The language of what was copied in VS Code or an editor made from it. */
function codeEditorMode(data: DataTransfer): string | null {
  try {
    const said = JSON.parse(data.getData("vscode-editor-data"));
    return typeof said.mode === "string" ? said.mode : null;
  } catch {
    return null;
  }
}

/** A picture on its own, such as a screenshot. Excel and Word add a picture of the
    text to the text, and nobody wants that one. */
function filesOnly(data: DataTransfer): File[] {
  const files = [...data.files];
  if (files.length === 0) return [];
  const html = data.getData("text/html");
  const { body } = new DOMParser().parseFromString(html, "text/html");
  const hasText = Boolean(body.textContent?.trim());
  return hasText || body.querySelector("table") ? [] : files;
}

function pastePlugin(editor: Editor): Plugin {
  const { schema } = editor;
  return new Plugin({
    props: {
      clipboardSerializer: copySerializer(schema),
      clipboardTextSerializer: copyText,
      handlePaste(view, event, slice) {
        const data = event.clipboardData;
        const { $from } = view.state.selection;
        if (!data || $from.parent.type.spec.code) return false;
        const text = data.getData("text/plain");
        const files = filesOnly(data);
        if (files.length > 0) return editor.commands.putFiles(files, $from.pos);
        const language = codeEditorMode(data);
        if (language && text.includes("\n") && language !== "markdown") {
          pasteOutside(view, codeSlice(text, language, schema));
          return true;
        }
        const html = data.getData("text/html");
        if (html.includes(OURS)) return pasteOwn(view, slice);
        const saysMore = language === "markdown" || isBareHtml(html);
        const got = text && saysMore ? textSlice(text, schema, $from) : slice;
        if (isInCell($from)) {
          // Cells are for the table itself, which has a place for each.
          if (!html || got === slice) return false;
          insert(view, fitCell(got, $from), true);
          return true;
        }
        if (got.size === 0) return false;
        pasteOutside(view, got);
        return true;
      },
      transformPastedHTML: (html) => blobPictures(cleanHtml(html)),
      clipboardTextParser: (text, $at) => textSlice(text, schema, $at),
      transformPasted: (slice, view) =>
        fitCell(slice, view.state.selection.$from),
    },
  });
}

const codeSlice = (text: string, language: string, schema: Schema) =>
  new Slice(
    Fragment.from(
      schema.nodes.codeBlock.create(
        { language: language === "plaintext" ? null : language },
        schema.text(text.replace(/\r\n?/g, "\n").replace(/\n$/, "")),
      ),
    ),
    0,
    0,
  );

/** The same as whole blocks, for a place where there is no line to paste it in. */
export const blocksOf = (text: string, doc: ProseMirrorNode) =>
  textSlice(text, doc.type.schema, doc.resolve(0)).content;

function textSlice(text: string, schema: Schema, $at: ResolvedPos): Slice {
  const cells = readCells(text);
  if (cells) return cellsSlice(cells, schema);
  return isMarkdown(text)
    ? markdownSlice(text, schema)
    : plainSlice(text, schema, $at);
}

export const Paste = Extension.create({
  name: "pagePaste",
  addProseMirrorPlugins() {
    return [pastePlugin(this.editor)];
  },
});
