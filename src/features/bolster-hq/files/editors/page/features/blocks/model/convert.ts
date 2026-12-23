import { Fragment, type Node, type Schema } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { moveIn, nameUnit, replaceUnit } from "./changes";
import { rootsOf } from "./nest";
import type { KindKey } from "./kinds";
import { tinted, tintOf } from "./tints";
import {
  endOf,
  followersOf,
  indentOf,
  insideOf,
  isBox,
  lineOf,
  outerOf,
  type Unit,
  unitById,
} from "./units";

/* Turning a block into another kind. Its words, the blocks inside it, its color and
   its id stay, so that links to it go on working. */

interface Parts {
  /** The line of text itself. */
  line: Fragment;
  /** The blocks inside it. */
  inside: readonly Node[];
}

const partsOf = (unit: Unit): Parts | null => {
  const { node } = unit;
  if (node.type.spec.code) return { line: fromCode(node), inside: [] };
  const line = lineOf(unit);
  return line || isBox(node)
    ? { line: line?.node.content ?? Fragment.empty, inside: insideOf(unit) }
    : null;
};

/** Whether "Turn into" means anything for a block. */
export const canTurn = (unit: Unit) => partsOf(unit) !== null;

/** Lines of code are lines of text with breaks between them, and the other way round. */
const fromCode = ({ textContent, type }: Node) =>
  fromLines(type.schema, textContent);
const fromLines = (schema: Schema, text: string): Fragment =>
  Fragment.from(
    text
      .split("\n")
      .flatMap((text, i) => [
        ...(i > 0 ? [schema.nodes.hardBreak.create()] : []),
        ...(text ? [schema.text(text)] : []),
      ]),
  );
const toCode = (schema: Schema, line: Fragment) => {
  const text = line.textBetween(0, line.size, "\n", (leaf) =>
    leaf.type.name === "hardBreak" ? "\n" : (leaf.attrs.label ?? ""),
  );
  return text ? schema.text(text) : null;
};

/** Words of one line as another line can hold them, when the two are joined. */
export function wordsFor(into: Node, from: Node, words = from.content) {
  const { schema } = into.type;
  if (into.type.spec.code) return Fragment.from(toCode(schema, words));
  return from.type.spec.code
    ? fromLines(schema, words.textBetween(0, words.size))
    : words;
}

const TOGGLES: Partial<Record<KindKey, number>> = {
  toggle1: 1,
  toggle2: 2,
  toggle3: 3,
};
const LISTS: Partial<Record<KindKey, [list: string, item: string]>> = {
  bullet: ["bulletList", "listItem"],
  number: ["orderedList", "listItem"],
  todo: ["taskList", "taskItem"],
};
/** The kinds that blocks can be moved in below. */
const CARRIES = new Set<KindKey>(["text"]);
/** The kinds that take the blocks below them inside. */
const HOLDS = new Set<KindKey>([
  "bullet",
  "number",
  "todo",
  "toggle",
  "toggle1",
  "toggle2",
  "toggle3",
  "quote",
  "callout",
]);

/**
 * The blocks for some text as another kind.
 *
 * @param id for the block itself
 * @param more settings only this kind has, such as `start` of a numbered list
 */
export function makeKind(
  schema: Schema,
  key: KindKey,
  { line, inside }: Parts = { line: Fragment.empty, inside: [] },
  id: string | null = null,
  more: Record<string, unknown> = {},
): Node[] {
  const { nodes } = schema;
  const text = nodes.paragraph;
  const list = LISTS[key];
  if (list) {
    const { checked, ...forList } = more;
    const item = nodes[list[1]].create(
      { blockId: id, ...(key === "todo" && checked ? { checked } : {}) },
      [text.create(null, line), ...inside],
    );
    return [nodes[list[0]].create(forList, item)];
  }
  if (key.startsWith("toggle"))
    return [
      nodes.details.create({ blockId: id, level: TOGGLES[key] ?? null }, [
        nodes.detailsSummary.create(null, line),
        nodes.detailsContent.create(
          null,
          inside.length ? inside : text.create(),
        ),
      ]),
    ];
  if (key === "quote" || key === "callout")
    return [
      nodes[key === "quote" ? "blockquote" : "callout"].create(
        { blockId: id, ...(key === "callout" ? { icon: "💡", ...more } : {}) },
        [text.create(null, line), ...inside],
      ),
    ];
  if (key === "code")
    return [
      nodes.codeBlock.create({ blockId: id, ...more }, toCode(schema, line)),
      ...inside,
    ];
  if (key === "text") return [text.create({ blockId: id }, line), ...inside];
  const level = Number(key.slice("heading".length));
  return [nodes.heading.create({ blockId: id, level }, line), ...inside];
}

/**
 * Turns the block that starts here into another kind. Also works on the first line of a
 * callout, which is then its own block inside it.
 */
export function turnInto(
  tr: Transaction,
  unit: Unit,
  key: KindKey,
  more: Record<string, unknown> = {},
) {
  const parts = partsOf(unit);
  if (!parts) return;
  const { schema } = tr.doc.type;
  const indent = indentOf(tr.doc, unit);
  const followers = HOLDS.has(key) ? followersOf(tr.doc, unit) : [];
  const id = nameUnit(tr, unit);
  let { inside } = parts;
  if (followers.length > 0) {
    const from = endOf(outerOf(tr.doc, unit));
    const to = endOf(outerOf(tr.doc, followers[followers.length - 1]));
    const below = tr.doc.slice(from, to).content.content;
    inside = [...inside, ...below.map((node) => moveIn(node, -indent - 1))];
    tr.delete(from, to);
  }
  // A list item's or toggle's blocks were further in. A quote's stood below each other.
  const step = isBox(unit.node) || !CARRIES.has(key) ? 0 : 1;
  const [first, ...rest] = makeKind(
    schema,
    key,
    HOLDS.has(key) ? { line: parts.line, inside } : { ...parts, inside: [] },
    id,
    {
      ...(unit.node.attrs.checked ? { checked: true } : {}),
      ...more,
    },
  );
  const blocks = [first, ...rest].map((n) => moveIn(n, indent));
  if (!HOLDS.has(key))
    blocks.push(...inside.map((n) => moveIn(n, indent + step)));
  replaceUnit(tr, unit, withTint(blocks, tintOf(unit.node)));
}

/** The color goes to the block itself, which in a list is the line. */
function withTint([first, ...rest]: Node[], color: string | null): Node[] {
  if (!color) return [first, ...rest];
  const inner = first.firstChild;
  const isListOf = first.type.name.endsWith("List") && inner;
  return [
    isListOf
      ? first.copy(Fragment.from(tinted(inner, color)))
      : tinted(first, color),
    ...rest,
  ];
}

/** Turns several blocks, each by itself. What is moved in below one of them goes along
    as it is. */
export function turnAll(tr: Transaction, units: Unit[], key: KindKey) {
  const ids = rootsOf(tr, units).map((u) => nameUnit(tr, u));
  for (const id of ids) {
    const unit = unitById(tr.doc, id);
    if (unit) turnInto(tr, unit, key);
  }
}
