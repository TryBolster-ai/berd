import type { Node } from "@tiptap/pm/model";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import { looksOf } from "../model/changes";
import { turnInto } from "../model/convert";
import { caretAt, type IsOpen, startOf } from "../model/lines";
import { outdentUnits } from "../model/nest";
import {
  endOf,
  holdersIn,
  indentOf,
  isEmptyBody,
  isItem,
  isToggle,
  kidsOf,
  lineOf,
  parentOf,
  siblingAfter,
  type Unit,
  unitAround,
} from "../model/units";
import { isOpenIn } from "../looks/openToggles";
import { keepSelection } from "../select/keep";
import { eraseText } from "./eraseText";
import { step } from "./step";

/* Enter, as in Notion: a list goes on, a title is followed by text, and on an empty
   line it leads out of whatever the line is in. */

interface Here {
  tr: Transaction;
  unit: Unit;
  line: Unit;
  isOpen: IsOpen;
}

const paragraph = (from: Node, attrs: object, content?: Node["content"]) =>
  from.type.schema.nodes.paragraph.create(attrs, content);

const put = ({ tr }: Here, pos: number, node: Node) => tr.insert(pos, node);
const caret = ({ tr }: Here, pos: number) =>
  tr.setSelection(caretAt(tr.doc, pos));

/** What stands behind the caret goes to the next line. */
function takeTail({ tr, line }: Here) {
  const { $from } = tr.selection;
  const tail = line.node.content.cut($from.parentOffset);
  if (tail.size > 0) tr.delete($from.pos, $from.end());
  return tail;
}

const isBare = (unit: Unit) =>
  isToggle(unit.node)
    ? isEmptyBody(unit.node.child(1))
    : kidsOf(unit).length === 0;

/** Leads out of a list, a toggle, a quote or an indent. False when there is nothing to
    leave, or when the line is in the middle of it. */
function leave({ tr, unit }: Here): boolean {
  const { doc } = tr;
  const own = indentOf(doc, unit);
  switch (unit.node.type.name) {
    case "listItem":
    case "taskItem": {
      if (!isBare(unit)) return false;
      const parent = parentOf(doc, unit);
      if (own > 0 || isItem(parent?.node)) return outdentUnits(tr, [unit]);
      turnInto(tr, unit, "text");
      return true;
    }
    case "details":
    case "blockquote":
      if (!isBare(unit)) return false;
      turnInto(tr, unit, "text");
      return true;
    case "paragraph": {
      const next = siblingAfter(doc, unit);
      if (next && (own === 0 || indentOf(doc, next) >= own)) return false;
      return outdentUnits(tr, [unit]);
    }
    default:
      return false;
  }
}

function splitItem(here: Here) {
  const { tr, unit, line } = here;
  const { $from } = tr.selection;
  const attrs = { ...looksOf(unit.node), checked: false };
  const text = looksOf(line.node);
  if ($from.parentOffset === 0 && line.node.content.size > 0) {
    // The words keep their tick, their id and what is inside them.
    put(
      here,
      unit.pos,
      unit.node.type.create(attrs, paragraph(line.node, text)),
    );
    return;
  }
  tr.split($from.pos, 2, [
    { type: unit.node.type, attrs },
    { type: line.node.type, attrs: text },
  ]);
}

function splitToggle(here: Here) {
  const { tr, unit, line, isOpen } = here;
  const { $from } = tr.selection;
  const { schema } = tr.doc.type;
  const indent = { indent: unit.node.attrs.indent };
  if ($from.parentOffset === 0 && line.node.content.size > 0) {
    put(here, unit.pos, paragraph(line.node, indent));
    return;
  }
  const tail = takeTail(here);
  const now = tr.doc.nodeAt(unit.pos);
  if (!now) return;
  const toggle = { node: now, pos: unit.pos };
  if (!isOpen(unit.node)) {
    const { details, detailsSummary, detailsContent } = schema.nodes;
    const at = endOf(toggle);
    put(
      here,
      at,
      details.create(looksOf(unit.node), [
        detailsSummary.create(null, tail),
        detailsContent.create(null, paragraph(line.node, {})),
      ]),
    );
    caret(here, at + 2);
    return;
  }
  const [{ node: body, start }] = holdersIn(toggle);
  const first = paragraph(line.node, {}, tail);
  // An empty toggle already has the line to write in.
  if (isEmptyBody(body))
    tr.replaceWith(start, start + body.content.size, first);
  else put(here, start, first);
  caret(here, start + 1);
}

function splitQuote(here: Here) {
  const { tr, unit, line } = here;
  const { $from } = tr.selection;
  const indent = { indent: unit.node.attrs.indent };
  if ($from.parentOffset === 0 && line.node.content.size > 0) {
    put(here, unit.pos, paragraph(line.node, indent));
    return;
  }
  const hasMore = kidsOf(unit).length > 0;
  const tail = takeTail(here);
  const now = tr.doc.nodeAt(unit.pos);
  if (!now) return;
  const at = hasMore
    ? startOf(line) + (now.firstChild?.content.size ?? 0) + 1
    : unit.pos + now.nodeSize;
  put(here, at, paragraph(line.node, hasMore ? {} : indent, tail));
  caret(here, at + 1);
}

function splitText(here: Here) {
  const { tr, line } = here;
  const { $from } = tr.selection;
  const isText = line.node.type.name === "paragraph";
  const attrs = isText
    ? looksOf(line.node)
    : { indent: line.node.attrs.indent };
  // At the start an empty line goes above, and the words stay the same block.
  if ($from.parentOffset === 0 && line.node.content.size > 0)
    put(here, line.pos, paragraph(line.node, attrs));
  else
    tr.split($from.pos, 1, [
      { type: line.node.type.schema.nodes.paragraph, attrs },
    ]);
}

export const enter = step((tr, state) => {
  if (!(state.selection instanceof TextSelection)) return false;
  if (!state.selection.empty) eraseText(tr);
  const { $from } = tr.selection;
  const unit = unitAround($from);
  const line = unit && lineOf(unit);
  // Code and the cells of a table have an Enter of their own.
  if (!line || line.node !== $from.parent || line.node.type.spec.code)
    return false;
  const here: Here = { tr, unit, line, isOpen: isOpenIn(state) };
  if (line.node.content.size === 0 && keepSelection(tr, () => leave(here)))
    return true;
  if (isItem(unit.node)) splitItem(here);
  else if (isToggle(unit.node)) splitToggle(here);
  else if (unit.node.type.name === "blockquote") splitQuote(here);
  else splitText(here);
  return true;
});
