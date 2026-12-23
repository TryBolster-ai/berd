import type { JSONContent } from "@tiptap/core";
import { Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { yUndoPluginKey } from "@tiptap/y-tiptap";
import { afterEach } from "vitest";
import * as Y from "yjs";
import { editorExtensions } from "../editors/page/extensions";
import { togglesOf } from "../editors/page/features/blocks/looks/openToggles";
import { kindOf } from "../editors/page/features/blocks/model/kinds";
import {
  holdersIn,
  indentOf,
  isColumns,
  isItem,
  lineOf,
  pageOf,
  type Unit,
  unitsOf,
} from "../editors/page/features/blocks/model/units";
import { BlockSelection } from "../editors/page/features/blocks/select/BlockSelection";
import type { OpenPage } from "../editors/page/features/types";
import type { HqFile } from "../types";

/* Pages as a drawing of what someone sees, for tests of writing and arranging blocks:
 *
 *   p Some text^        a line of text with the caret behind it
 *   ~p Moved in         moved in by one step
 *   - One               lists, with what is inside a line below it
 *     - Two
 *   * h1 Title          a star before a block that is selected as a whole
 *
 * h1-h6 are headings, "1." numbers, [ ] and [x] to-dos, > a toggle, >1 a toggle
 * heading, q a quote, ! a callout, ` code, --- a divider, ||| columns and | a column. */

// A page has no size here, and the editor asks where the caret is to scroll to it.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();

type Line = { depth: number; mark: string; indent: number; text: string };
const LINE =
  /^(\s*)(~*)(p|h\d|-{3}|-|\d+\.|\[.\]|>\d?|q|!|`|\|{3}|\|)(?: (.*))?$/;

const read = (drawing: string): Line[] => {
  const lines = drawing.replace(/^\n|\n\s*$/g, "").split("\n");
  const margin = Math.min(...lines.map((l) => l.length - l.trimStart().length));
  return lines.map((line) => {
    const match = LINE.exec(line.slice(margin));
    if (!match) throw new Error(`Not a block: ${line}`);
    const [, space, indent, mark, text = ""] = match;
    return { depth: space.length / 2, mark, indent: indent.length, text };
  });
};

const words = (text: string): JSONContent[] =>
  text ? [{ type: "text", text }] : [];
const line = (text: string): JSONContent => ({
  type: "paragraph",
  content: words(text),
});

function build(lines: Line[]): JSONContent[] {
  const made: JSONContent[] = [];
  for (let i = 0; i < lines.length; ) {
    const { mark, indent, text, depth } = lines[i];
    let end = i + 1;
    while (end < lines.length && lines[end].depth > depth) end++;
    const inside = build(lines.slice(i + 1, end));
    i = end;
    const attrs = { indent: indent || null };
    const list = (type: string, item: JSONContent) => {
      const last = made.at(-1);
      if (last?.type === type && last.attrs?.indent === attrs.indent)
        last.content?.push(item);
      else {
        const start = Number.parseInt(mark, 10);
        made.push({
          type,
          attrs: { ...attrs, ...(start > 1 ? { start } : {}) },
          content: [item],
        });
      }
    };
    const content = [line(text), ...inside];
    if (mark === "-") list("bulletList", { type: "listItem", content });
    else if (/^\d/.test(mark))
      list("orderedList", { type: "listItem", content });
    else if (mark.startsWith("["))
      list("taskList", {
        type: "taskItem",
        attrs: { checked: mark === "[x]" },
        content,
      });
    else if (mark === "p") made.push({ ...line(text), attrs });
    else if (mark === "---") made.push({ type: "horizontalRule", attrs });
    else if (mark === "`")
      made.push({
        type: "codeBlock",
        attrs,
        content: words(text.replaceAll("\\n", "\n")),
      });
    else if (mark === "|||")
      made.push({ type: "columns", attrs, content: inside });
    else if (mark === "|") made.push({ type: "column", content: inside });
    else if (mark === "q") made.push({ type: "blockquote", attrs, content });
    else if (mark === "!") made.push({ type: "callout", attrs, content });
    else if (mark.startsWith("h"))
      made.push({
        type: "heading",
        attrs: { ...attrs, level: Number(mark[1]) },
        content: words(text),
      });
    else
      made.push({
        type: "details",
        attrs: { ...attrs, level: Number(mark[1]) || null },
        content: [
          { type: "detailsSummary", content: words(text) },
          {
            type: "detailsContent",
            content: inside.length ? inside : [line("")],
          },
        ],
      });
  }
  return made;
}

const MARKS: Record<string, string> = {
  text: "p",
  bullet: "-",
  toggle: ">",
  toggle1: ">1",
  toggle2: ">2",
  toggle3: ">3",
  quote: "q",
  callout: "!",
  code: "`",
};

function markOf(doc: Node, { node, pos }: Unit): string {
  const { parent, parentOffset } = doc.resolve(pos);
  if (isColumns(node)) return "|||";
  if (node.type.name === "horizontalRule") return "---";
  if (node.type.name === "taskItem") return node.attrs.checked ? "[x]" : "[ ]";
  if (node.type.name === "heading") return `h${node.attrs.level}`;
  const kind = kindOf(node, parent) ?? node.type.name;
  if (kind !== "number") return MARKS[kind] ?? kind;
  let index = 0;
  parent.forEach((_item, at, i) => {
    if (at === parentOffset) index = i;
  });
  const number = (Number(parent.attrs.start) || 1) + index;
  const { type } = parent.attrs;
  return `${type ? String.fromCharCode(type.charCodeAt(0) + number - 1) : number}.`;
}

/** Draws the page as it is now. */
export function draw({ state }: Editor): string {
  const { doc, selection } = state;
  const chosen =
    selection instanceof BlockSelection
      ? new Set(selection.units.map((u) => u.pos))
      : new Set<number>();
  const caret = (node: Node, pos: number) => {
    const text = node.textBetween(0, node.content.size, "\n", (leaf) =>
      leaf.type.name === "hardBreak" ? "\n" : "*",
    );
    if (!(selection instanceof TextSelection)) return text;
    const { from, to, empty } = selection;
    const spots = [
      ...(from >= pos && from <= pos + node.content.size ? [from - pos] : []),
      ...(!empty && to >= pos && to <= pos + node.content.size
        ? [to - pos]
        : []),
    ];
    let drawn = text;
    for (const at of spots.reverse())
      drawn = `${drawn.slice(0, at)}^${drawn.slice(at)}`;
    return drawn;
  };
  const lines: string[] = [];
  const add = (unit: Unit, depth: number) => {
    const { node } = unit;
    const text = lineOf(unit);
    const indent = isItem(node) && depth === -1 ? 0 : indentOf(doc, unit);
    lines.push(
      [
        "  ".repeat(depth),
        "~".repeat(indent),
        chosen.has(unit.pos) ? "* " : "",
        markOf(doc, unit),
        node.attrs.tint ? `{${node.attrs.tint}}` : "",
        text
          ? ` ${caret(text.node, text.pos + 1).replaceAll("\n", "\\n")}`
          : "",
      ]
        .join("")
        .trimEnd(),
    );
    for (const holder of holdersIn(unit)) {
      const kids = unitsOf(holder);
      if (isColumns(node)) lines.push(`${"  ".repeat(depth + 1)}|`);
      const at = depth + (isColumns(node) ? 2 : 1);
      for (const kid of kids) {
        const isFiller =
          unit.node.type.name === "details" &&
          kids.length === 1 &&
          kid.node.type.name === "paragraph" &&
          kid.node.content.size === 0;
        const { from, to } = selection;
        if (isFiller && !(from > kid.pos && to < kid.pos + 2 + 1)) continue;
        add(kid, at);
      }
    }
  };
  for (const unit of unitsOf(pageOf(doc))) add(unit, 0);
  return `\n${lines.join("\n")}\n`;
}

/** A drawing in a test, without the space before it. */
export function drawing(text: string): string {
  const lines = text.replace(/^\n|\n\s*$/g, "").split("\n");
  const margin = Math.min(...lines.map((l) => l.length - l.trimStart().length));
  return `\n${lines.map((l) => l.slice(margin).trimEnd()).join("\n")}\n`;
}

const page = (id: string): OpenPage => ({
  id,
  readOnly: false,
  file: () => ({ id, kind: "page", role: "owner" }) as HqFile,
});

/* An open editor still looks at the page a moment after something changed. When the test
   and its page were gone by then, on a busy computer, that stopped the whole run although
   every test had passed. So each editor is closed with its test, whoever opened it. */
const opened: Editor[] = [];
afterEach(() => {
  for (const editor of opened.splice(0))
    if (!editor.isDestroyed) editor.destroy();
});

let count = 0;
/** Opens a drawn page in the real editor. "^" is the caret, and two are a selection. */
export function open(text: string, shared = new Y.Doc()) {
  count += 1;
  const editor = new Editor({
    element: document.body.appendChild(document.createElement("div")),
    extensions: editorExtensions(page(`p${count}`), shared),
    enableContentCheck: true,
  });
  opened.push(editor);
  if (text)
    editor.commands.setContent(
      { type: "doc", content: build(read(text)) },
      { errorOnInvalidContent: true },
    );
  // Every toggle is open here, unless a test closes it.
  editor.state.doc.descendants((node) => {
    if (node.type.name === "details")
      togglesOf(editor.state)?.set(node.attrs.blockId, true);
  });
  placeCaret(editor);
  // Drawing the page is nothing to undo.
  yUndoPluginKey.getState(editor.state)?.undoManager.clear();
  return editor;
}

function placeCaret(editor: Editor) {
  const spots: number[] = [];
  editor.state.doc.descendants((node, pos) => {
    for (const { index } of node.text?.matchAll(/\^/g) ?? [])
      spots.push(pos + index - spots.length);
  });
  if (spots.length === 0) return;
  const { tr } = editor.state;
  for (const at of spots) tr.delete(at, at + 1);
  const [from, to = from] = spots;
  tr.setSelection(TextSelection.create(tr.doc, from, to));
  editor.view.dispatch(tr);
}

const isMac = /Mac/.test(navigator.platform);
/** Presses keys, such as "Mod-Shift-d". */
export function press(editor: Editor, ...keys: string[]) {
  for (const name of keys) {
    const parts = name.split("-");
    const key = parts.pop() ?? "";
    const has = (part: string) => parts.includes(part);
    const event = new KeyboardEvent("keydown", {
      key: key === "Space" ? " " : key,
      keyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0,
      shiftKey: has("Shift"),
      altKey: has("Alt"),
      ctrlKey: has("Mod") && !isMac,
      metaKey: has("Mod") && isMac,
    });
    const { view } = editor;
    view.someProp("handleKeyDown", (handle) => handle(view, event));
  }
}

/** Types letters one by one, as a person does. */
export function type(editor: Editor, text: string) {
  const { view } = editor;
  for (const letter of text) {
    const { from, to } = view.state.selection;
    const plain = () => view.state.tr.insertText(letter);
    const taken = view.someProp("handleTextInput", (handle) =>
      handle(view, from, to, letter, plain),
    );
    if (!taken) view.dispatch(plain());
  }
}
