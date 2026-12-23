import { markdownToPage } from "@hq-shared/page/format.mjs";
import {
  Fragment,
  type Node,
  type NodeType,
  type Schema,
  Slice,
} from "@tiptap/pm/model";
import {
  type EditorState,
  Selection,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import {
  insertBlocks,
  removeUnits,
  standalone,
} from "../../blocks/model/changes";
import { endOf, type Unit, unitAround } from "../../blocks/model/units";
import { placeBelow } from "../../blocks/model/nest";
import { putBlocks } from "../../blocks/put";
import { withoutOutside } from "../../../../../../../../../server/files/agent/shared/outside.mjs";
import { type About, rangeOfAbout, unitsOfAbout } from "./about";
import { codeIn, withoutFence } from "./wishes";

/* Putting an answer in the page. Each is one change, so one undo takes it back. */

export interface Accepted {
  about: About;
  answer: string;
  /** What the agent was given to read, see docOf(). */
  given: string[];
}

/**
 * An answer as the blocks of a page. What asks another website for something, such as a
 * picture, only from an address that was in what the agent was given.
 *
 * Never fails, as this runs while the answer is written. Should it ever be something no
 * page can hold, it is shown as the plain text it is.
 */
export function docOf(schema: Schema, answer: string, given: string[]): Node {
  const text = withoutFence(answer);
  try {
    return schema.nodeFromJSON(
      withoutOutside(markdownToPage(text), given.join("\n")),
    );
  } catch {
    const { doc, paragraph } = schema.nodes;
    const lines = text.split(/\n+/).filter(Boolean);
    return doc.create(
      null,
      lines.map((line) => paragraph.create(null, schema.text(line))),
    );
  }
}

const isLine = (doc: Node) =>
  doc.childCount === 1 && doc.firstChild?.type.name === "paragraph";

/** In a table there is only room for text, so blocks become lines of it. */
function asText(doc: Node): Fragment {
  const { hardBreak } = doc.type.schema.nodes;
  const lines: Fragment[] = [];
  doc.descendants((node) => {
    if (!node.isTextblock) return true;
    lines.push(node.content);
    return false;
  });
  return lines.reduce(
    (all, line, i) =>
      i === 0 ? line : all.addToEnd(hardBreak.create()).append(line),
    Fragment.empty,
  );
}

const onlyText = (type: NodeType) => type.spec.tableRole !== undefined;

/** Puts the answer in place of what it is about. False when that is gone. */
export function replaceAbout(
  tr: Transaction,
  state: EditorState,
  { about, answer, given }: Accepted,
): boolean {
  const range = rangeOfAbout(state, about);
  if (!range) return false;
  const doc = docOf(state.schema, answer, given);
  if (about.is === "blocks") {
    replaceUnits(tr, unitsOfAbout(state, about), doc);
    return true;
  }
  const { from, to } = range;
  const $from = tr.doc.resolve(from);
  const { parent } = $from;
  if (parent.type.spec.code) {
    const code = codeIn(answer);
    if (code) tr.replaceWith(from, to, state.schema.text(code));
    else tr.delete(from, to);
    return true;
  }
  const inCell = $from.depth > 1 && onlyText($from.node(-1).type);
  if (inCell || (isLine(doc) && (about.is === "text" || isEmpty(parent)))) {
    const content = inCell
      ? asText(doc)
      : (doc.firstChild?.content ?? Fragment.empty);
    tr.replaceWith(from, to, content);
    tr.setSelection(TextSelection.create(tr.doc, from + content.size));
    return true;
  }
  if (about.is === "line") {
    tr.setSelection(TextSelection.create(tr.doc, from));
    putAndFollow(tr, () => putBlocks(tr, [...doc.children]));
    return true;
  }
  const unit = unitAround($from);
  // All of a line that becomes something else, such as a table.
  if (unit?.node === parent && from === $from.start() && to === $from.end())
    replaceUnits(tr, [unit], doc);
  else
    putAndFollow(tr, () =>
      tr.replaceRange(from, to, new Slice(doc.content, 0, 0)),
    );
  return true;
}

const isEmpty = (node: Node) => node.content.size === 0;

/** Puts the answer below it and leaves it as it is. */
export function putBelow(
  tr: Transaction,
  state: EditorState,
  { about, answer, given }: Accepted,
): boolean {
  const range = rangeOfAbout(state, about);
  if (!range) return false;
  const last =
    unitsOfAbout(state, about).at(-1) ?? unitAround(tr.doc.resolve(range.to));
  if (!last) return false;
  const blocks = [...docOf(state.schema, answer, given).children];
  putAndFollow(tr, () => insertBlocks(tr, placeBelow(tr, last), blocks));
  return true;
}

/** The caret goes to the end of what was put in, where writing goes on. */
function putAndFollow(tr: Transaction, put: () => void) {
  const start = tr.steps.length;
  put();
  let end: number | null = null;
  tr.mapping.slice(start).maps.forEach((map, i, maps) => {
    map.forEach((_from, _to, _newFrom, newTo) => {
      let at = newTo;
      for (const later of maps.slice(i + 1)) at = later.map(at, 1);
      end = Math.max(end ?? 0, at);
    });
  });
  if (end === null) return;
  tr.setSelection(Selection.near(tr.doc.resolve(end), -1));
}

function replaceUnits(tr: Transaction, units: Unit[], doc: Node) {
  const [first] = units;
  const last = units.at(-1);
  if (!first || !last) return;
  const blocks = asTheSame(standalone(tr.doc, units), doc.children);
  putAndFollow(tr, () => {
    const start = tr.steps.length;
    // In before out, so that a list is never empty in between.
    insertBlocks(tr, endOf(last), blocks);
    const moved = tr.mapping.slice(start);
    removeUnits(
      tr,
      units.map(({ node, pos }) => ({ node, pos: moved.map(pos, -1) })),
    );
  });
}

/**
 * Blocks that were only written anew stay the same blocks: links to them and comments
 * on them go on working, and what Markdown cannot say, such as a colour or how far they
 * are moved in, is kept.
 */
const asTheSame = (old: readonly Node[], made: readonly Node[]): Node[] =>
  made.map((node, i) =>
    old[i]?.type === node.type ? sameAs(old[i], node) : node,
  );

function sameAs(old: Node, made: Node): Node {
  if (made.isText || made.isLeaf) return made;
  const attrs = { ...made.attrs };
  for (const [name, value] of Object.entries(old.attrs))
    if (name === "blockId" ? value : (attrs[name] ?? null) === null)
      attrs[name] = value;
  // It was decided on by putting the answer in its place.
  if ("suggestion" in attrs) attrs.suggestion = null;
  const inside = made.isTextblock
    ? made.content
    : Fragment.from(asTheSame(old.children, made.children));
  return made.type.create(attrs, inside, made.marks);
}
