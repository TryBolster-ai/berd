import { blockWith } from "./finding.js";
import { isThere } from "./inside.js";

/* Which paragraph or table a step means. An agent sees a number before each, and names them
   by it. The numbers stay what they were when it read the document, whatever the steps
   before did and whatever others typed since. */

/** Called once before the first step.
    @param shown what the numbers stood for, if the agent read the document */
export function startWith(shown) {
  numbers.shown =
    shown ??
    blocksOf(Api.GetDocument()).map((block) => ({ id: block.GetInternalId() }));
}
/** Keeps that for the steps.
    @returns [{id, words}], with the words that a paragraph had then, see `rewrite` */
export function numbers() {
  return numbers.shown;
}

/** The paragraphs and tables of the document or of a cell, in order. Those that somebody
    put a content control around count like the others. */
export function blocksOf(content) {
  const blocks = [];
  for (let i = 0; i < content.GetElementsCount(); i++) {
    const element = content.GetElement(i);
    const type = element?.GetClassType?.();
    if (type === "blockLvlSdt") blocks.push(...blocksOf(element.GetContent()));
    else if (type === "paragraph" || type === "table") blocks.push(element);
  }
  return blocks;
}

export function isTable(block) {
  return block.GetClassType() === "table";
}

export function blockAt(number) {
  const all = numbers();
  const id = all[Number(number) - 1]?.id;
  if (id === undefined)
    throw new Error(
      `There is nothing with the number ${number}. The last one is ${all.length}`,
    );
  const block = Api.GetByInternalId(id);
  if (!block || !isThere(block))
    throw new Error(`Number ${number} is no longer in the document`);
  return block;
}

export function paragraphAt(number) {
  const block = blockAt(number);
  if (isTable(block))
    throw new Error(`Number ${number} is a table and not a paragraph`);
  return block;
}
export function tableAt(number) {
  const block = blockAt(number);
  if (!isTable(block))
    throw new Error(`Number ${number} is a paragraph and not a table`);
  return block;
}

/** @param wanted numbers, and stretches such as "5-9". One may go on behind the last
      paragraph, which agents write for "all the rest"
    @returns the numbers, each once */
export function numbersIn(wanted) {
  const last = numbers()?.length ?? Number.POSITIVE_INFINITY;
  const found = [wanted].flat(2).flatMap((one) => {
    const [, from, to] = /^\s*(\d+)\s*(?:[-–]\s*(\d+))?\s*$/.exec(one) ?? [];
    if (!from) throw new Error(`"${one}" is not a number, or numbers like 5-9`);
    const first = Number(from);
    const end = to ? Math.max(Math.min(Number(to), last), first) : first;
    return Array.from({ length: end - first + 1 }, (_, i) => first + i);
  });
  return [...new Set(found)];
}

/** The paragraphs of a paragraph or table: itself, or those in its cells. */
export function paragraphsIn(block) {
  if (!isTable(block)) return [block];
  return cellsOf(block).flatMap((cells) =>
    cells.flatMap((cell) => blocksOf(cell.GetContent()).flatMap(paragraphsIn)),
  );
}

/** @returns the cells of each row */
export function cellsOf(table) {
  return Array.from({ length: table.GetRowsCount() }, (_, r) => {
    const row = table.GetRow(r);
    return Array.from({ length: row.GetCellsCount() }, (_, c) =>
      row.GetCell(c),
    );
  });
}

/** Puts something new below a place.
    @param where a number, 0 for the top, words that are there, or nothing for the end.
      Agents also write "end" and "start", and mean these and no words in the document
    @param elements paragraphs and tables that are nowhere yet */
export function putIn(where, elements) {
  const isAtEnd = where === undefined || where === "end";
  const isAtTop = ["0", "start", "top"].includes(String(where).trim());
  const doc = Api.GetDocument();
  const count = doc.GetElementsCount();
  let at = count;
  let empty = null;
  if (isAtEnd) {
    const last = doc.GetElement(count - 1);
    const isEmpty =
      last?.GetClassType() === "paragraph" &&
      last.GetElementsCount() <= 1 &&
      last.GetText({ Numbering: false }).trim() === "";
    // A new document has one empty line, and so has one that ends with a table.
    if (isEmpty) empty = last;
  } else if (isAtTop) at = 0;
  else {
    const isNumber = /^\s*\d+\s*$/.test(where);
    at = topOf(isNumber ? blockAt(where) : blockWith(String(where))) + 1;
  }
  // The last one first. A table at the very end would get a paragraph from the editor, and
  // then there would be two.
  for (const element of elements.toReversed()) doc.AddElement(at, element);
  if (empty && !doc.IsTrackRevisions() && !isTable(elements.at(-1)))
    empty.Delete();
}

/** Where it is among the elements of the document, or where the content control is that
    it stands in. */
export function topOf(block) {
  const doc = Api.GetDocument();
  const id = block.GetInternalId();
  for (let i = 0; i < doc.GetElementsCount(); i++) {
    const element = doc.GetElement(i);
    const inside =
      element.GetClassType() === "blockLvlSdt"
        ? blocksOf(element.GetContent())
        : [element];
    if (inside.some((one) => one.GetInternalId?.() === id)) return i;
  }
  throw new Error("This place is not in the text of the document");
}
