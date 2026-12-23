import { newBlockId } from "@hq-shared/page/extensions.mjs";
import * as Y from "yjs";

/* About a sentence. Less than that is what two people do who write side by side, and
   then a paragraph that someone just deleted would come back again and again. */
const LEAST_LETTERS = 40;

/** Cells of a table. One alone would push the others aside. */
const CELLS = ["tableCell", "tableHeader"];

type Parent = Y.XmlElement | Y.XmlFragment;
/** The letters of a text in the order they are read. */
interface Run {
  letters: string;
  /** Nobody else may have seen them. */
  isNew: boolean;
  /** HQ has them after all, and they may have been there in time. */
  isSent: boolean;
}

/** How much HQ has of what each client wrote, as in a Yjs state vector. */
export type Known = Map<number, number>;

/** What was known before these changes. */
export function knownBefore(all: Known, unsent: Uint8Array[]): Known {
  const known = new Map(all);
  for (const update of unsent)
    for (const [client, clock] of Y.parseUpdateMeta(update).from)
      known.set(client, Math.min(clock, known.get(client) ?? clock));
  return known;
}

/** A part of the page with letters that HQ does not have, as it was. */
interface Part {
  element: Y.XmlElement;
  id: string | undefined;
  /** For each text in it. */
  runs: Run[][];
  letters: number;
  /** To put back. A cell gives what is in it. */
  copies: Y.XmlElement[];
}

const pageOf = (doc: Y.Doc) => doc.getXmlFragment("default");

const every = <T extends Y.XmlElement | Y.XmlText>(
  parent: Parent,
  kind: new () => T,
): T[] =>
  parent
    .toArray()
    .flatMap((child) => [
      ...(child instanceof kind ? [child] : []),
      ...(child instanceof Y.XmlElement ? every(child, kind) : []),
    ]);

function runsOf(text: Y.XmlText, known: Known, sent: Known): Run[] {
  const runs: Run[] = [];
  const add = (letters: string, isNew: boolean, isSent: boolean) => {
    if (letters) runs.push({ letters, isNew, isSent });
  };
  for (let item = text._start; item; item = item.right)
    if (!item.deleted && item.content instanceof Y.ContentString) {
      const { str } = item.content;
      const { client, clock } = item.id;
      const within = (all: Known) =>
        Math.min(str.length, Math.max(0, (all.get(client) ?? 0) - clock));
      const old = within(known);
      const there = Math.max(old, within(sent));
      add(str.slice(0, old), false, true);
      add(str.slice(old, there), true, true);
      add(str.slice(there), true, false);
    }
  return runs;
}
const lettersOf = (text: Y.XmlText) =>
  joined(runsOf(text, new Map(), new Map()));
const joined = (runs: Run[]) => runs.map((run) => run.letters).join("");
const newIn = (runs: Run[]) => joined(runs.filter((run) => run.isNew)).length;

function partOf(element: Y.XmlElement, known: Known, sent: Known): Part {
  const runs = every(element, Y.XmlText).map((text) =>
    runsOf(text, known, sent),
  );
  const isCell = CELLS.includes(element.nodeName);
  return {
    element,
    id: element.getAttribute("blockId"),
    runs,
    letters: runs.reduce((sum, all) => sum + newIn(all), 0),
    copies: (isCell ? element.toArray() : [element]).map(
      (block) => block.clone() as Y.XmlElement,
    ),
  };
}

/** Every part of the page with new letters in it, the outer ones first. */
function writtenIn(parent: Parent, known: Known, sent: Known): Part[] {
  return parent.toArray().flatMap((child) => {
    if (!(child instanceof Y.XmlElement)) return [];
    const isWritten = every(child, Y.XmlText).some(
      (text) => newIn(runsOf(text, known, sent)) > 0,
    );
    return isWritten
      ? [partOf(child, known, sent), ...writtenIn(child, known, sent)]
      : [];
  });
}

const isGone = (element: Y.XmlElement) => Boolean(element._item?.deleted);

/** Where something was among what is still there. */
function placeOf(element: Y.XmlElement) {
  let place = 0;
  for (let item = element._item?.left; item; item = item.left)
    if (!item.deleted && item.countable) place += item.length;
  return place;
}

/** The block of the page that something is in. */
function outermost(element: Y.XmlElement): Y.XmlElement {
  const { parent } = element;
  return parent instanceof Y.XmlElement ? outermost(parent) : element;
}

/** Where a place in one text is in another one, which was changed in one stretch. */
function placeIn(now: string, place: number, was: string) {
  const most = Math.min(now.length, was.length);
  let start = 0;
  while (start < most && now[start] === was[start]) start += 1;
  if (place <= start) return place;
  let end = 0;
  while (end < most - start && now.at(-1 - end) === was.at(-1 - end)) end += 1;
  const left = was.length - place;
  return left <= end ? now.length - left : start;
}

/** A paragraph that was made empty has no text at all to write in, so it gets one. A few
    words that someone was writing in it used to be lost then. Only what holds text can be
    empty: a list or a table always has something in it. */
function openUp(block: Y.XmlElement, { element, runs }: Part) {
  const isEmptied = block.length === 0 && block.nodeName === element.nodeName;
  if (isEmptied && runs.length === 1) block.insert(0, [new Y.XmlText()]);
}

/** Puts the new letters in a block where they were in `part`. Says no when the block is
    made of something else by now. */
function writeInto(block: Y.XmlElement, part: Part) {
  const { runs } = part;
  openUp(block, part);
  const texts = every(block, Y.XmlText);
  if (texts.length !== runs.length) return false;
  const now = texts.map(lettersOf);
  // Another tab with the same letters was here first.
  if (runs.every((all, i) => joined(all) === now[i])) return true;
  for (const [i, all] of runs.entries()) {
    const was = joined(all.filter((run) => !run.isNew));
    let place = 0;
    let added = 0;
    for (const { letters, isNew, isSent } of all) {
      if (!isNew) place += letters.length;
      // They got there before it was moved, and went along.
      else if (!(isSent && now[i].includes(letters))) {
        texts[i].insert(placeIn(now[i], place, was) + added, letters);
        added += letters.length;
      }
    }
  }
  return true;
}

function putBack(part: Part, page: Y.XmlFragment) {
  const { element, id, copies } = part;
  const moved = every(page, Y.XmlElement).find(
    (block) => id && block.getAttribute("blockId") === id,
  );
  if (moved && writeInto(moved, part)) return;
  if (part.letters < LEAST_LETTERS) return;
  if (moved) {
    // Beside it, so not with the same id.
    for (const copy of copies) copy.setAttribute("blockId", newBlockId());
    (moved.parent as Parent).insert(placeOf(moved) + 1, copies);
  } else if (CELLS.includes(element.nodeName))
    page.insert(placeOf(outermost(element)) + 1, copies);
  else (element.parent as Parent).insert(placeOf(element), copies);
}

/**
 * Takes in what others did, and keeps what this person wrote in a part of the page that
 * someone deleted or moved in the meantime.
 *
 * A letter in a deleted paragraph is deleted too, wherever it comes from. So whoever
 * wrote in a paragraph for an hour without a connection, while a colleague deleted it or
 * went back to a version without it, saw all of it disappear once they were connected,
 * and no version in the history had it. Now that paragraph is back, as they had it.
 *
 * To move a paragraph is to delete it and to make the same one elsewhere. The letters go
 * along with it, however few. When the colleague made something else of it, such as two
 * paragraphs, theirs and this one are beside each other.
 *
 * @param known what HQ surely had before the others did that
 * @param takeIn applies what others did to `doc`
 * @param sent what HQ has by now. That is more when its answer got lost, or came before
 *   the news of what others did. Whether that was in time to go along with a paragraph
 *   that was moved, only shows in that paragraph
 */
export function keepingWritten(
  doc: Y.Doc,
  known: Known,
  takeIn: () => void,
  sent = known,
) {
  const parts = writtenIn(pageOf(doc), known, sent);
  takeIn();
  // What is in a deleted part comes back with it.
  const gone = parts.filter(
    ({ element }) =>
      isGone(element) &&
      !(element.parent instanceof Y.XmlElement && isGone(element.parent)),
  );
  if (gone.length > 0)
    doc.transact(() => {
      for (const part of gone) putBack(part, pageOf(doc));
    });
}
