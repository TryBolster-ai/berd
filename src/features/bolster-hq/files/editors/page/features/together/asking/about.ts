import { pageToMarkdown } from "@hq-shared/page/format.mjs";
import type { Node } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import { type Place, placeOf, posOf, type Range } from "../../../places";
import { standalone } from "../../blocks/model/changes";
import {
  endOf,
  idsOf,
  lineOf,
  type Unit,
  unitsById,
} from "../../blocks/model/units";
import { chosenUnits, wholeUnits } from "../../blocks/select/chosen";

/**
 * The part of the page a request is about. Remembered so that it is still right after
 * others typed before it or in it.
 *
 * Text within one block is a stretch of letters. As soon as a selection goes over
 * several blocks it is about those blocks as a whole, because half a list with half a
 * paragraph cannot be written anew in a way anyone would expect.
 */
export type About =
  | { is: "text"; from: Place; to: Place }
  | { is: "blocks"; ids: string[] }
  /** An empty line, or the place right behind text, to write something new. */
  | { is: "line"; at: Place };

/** What a request here would be about: what is selected, or else the line. */
export function aboutHere(state: EditorState): About | null {
  const { selection } = state;
  const { from, to, $from, $to, empty } = selection;
  const whole = wholeUnits(state);
  if (whole.length > 0) return ofUnits(whole);
  if (empty)
    return $from.parent.isTextblock ? ofPlaces("line", state, from) : null;
  if ($from.sameParent($to) && $from.parent.isTextblock)
    return ofPlaces("text", state, from, to);
  return ofUnits(chosenUnits(state));
}

function ofPlaces(
  is: "text" | "line",
  state: EditorState,
  start: number,
  end = start,
): About | null {
  const from = placeOf(state, start);
  const to = placeOf(state, end);
  if (!from || !to) return null;
  return is === "line" ? { is, at: from } : { is, from, to };
}

/** Whole blocks. Null when one was made this moment and has no id yet. */
export function ofUnits(units: Unit[]): About | null {
  const ids = idsOf(units);
  return ids.length > 0 && ids.length === units.length
    ? { is: "blocks", ids }
    : null;
}

export const unitsOfAbout = (state: EditorState, about: About): Unit[] =>
  about.is === "blocks" ? unitsById(state.doc, about.ids) : [];

/** Where it is now. Null when it was deleted. */
export function rangeOfAbout(state: EditorState, about: About): Range | null {
  if (about.is === "line") {
    const at = posOf(state, about.at);
    return at === null ? null : { from: at, to: at };
  }
  if (about.is === "text") {
    const from = posOf(state, about.from);
    const to = posOf(state, about.to);
    return from !== null && to !== null && to > from ? { from, to } : null;
  }
  const units = unitsOfAbout(state, about);
  const [first] = units;
  const last = units.at(-1);
  return first && last ? { from: first.pos, to: endOf(last) } : null;
}

const markdownOf = (nodes: Node[]) =>
  pageToMarkdown({ type: "doc", content: nodes.map((n) => n.toJSON()) });

/** The text itself, as the agent reads it. */
export function textOfAbout(state: EditorState, about: About): string {
  const { doc, schema } = state;
  if (about.is === "blocks")
    return markdownOf(standalone(doc, unitsOfAbout(state, about)));
  const range = about.is === "text" ? rangeOfAbout(state, about) : null;
  if (!range) return "";
  const { parent } = doc.resolve(range.from);
  if (parent.type.spec.code) return doc.textBetween(range.from, range.to, "\n");
  const { content } = doc.slice(range.from, range.to);
  // A line by itself, also in a title: that it is one is said in the request.
  return doc.resolve(range.from).sameParent(doc.resolve(range.to))
    ? markdownOf([schema.nodes.paragraph.create(null, content)])
    : doc.textBetween(range.from, range.to, "\n");
}

/** Whether it is less than all the text of a line. */
export function isInLine(state: EditorState, about: About): boolean {
  if (about.is !== "text") return false;
  const range = rangeOfAbout(state, about);
  if (!range) return false;
  const $from = state.doc.resolve(range.from);
  return $from.parentOffset > 0 || range.to < $from.end();
}

/* Letters only, because Markdown writes others differently. */
const HERE = "HEREGOESTHEANSWER";
/** What is right around it matters most, and what comes before it more than after. */
const BEFORE = 24_000;
const AFTER = 8_000;

/**
 * The page with the place in it where the answer goes, so that the agent can go on
 * from the text before it. A long page is cut at both ends.
 */
export function pageAround(state: EditorState, about: About): string {
  const range = rangeOfAbout(state, about);
  if (!range) return "";
  const { tr } = state;
  const $from = state.doc.resolve(range.from);
  const mark = state.schema.text(HERE);
  if ($from.parent.isTextblock) tr.replaceWith(range.from, range.to, mark);
  else {
    const [first] = unitsOfAbout(state, about);
    const line = first && lineOf(first);
    const paragraph = state.schema.nodes.paragraph.create(null, mark);
    // In a list the first of its lines says where, as a list holds nothing else.
    if (line && line.pos !== first.pos)
      tr.replaceWith(line.pos + 1, line.pos + 1 + line.node.content.size, mark);
    else tr.replaceWith(range.from, range.to, paragraph);
  }
  const page = pageToMarkdown(tr.doc.toJSON());
  const at = page.indexOf(HERE);
  if (at < 0) return page.slice(0, BEFORE);
  const before = page.slice(Math.max(0, at - BEFORE), at);
  const after = page.slice(at + HERE.length, at + HERE.length + AFTER);
  return `${before}<here/>${after}`.trim();
}
