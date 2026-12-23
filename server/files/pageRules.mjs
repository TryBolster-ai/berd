import * as Y from "yjs";
import { FileError } from "./errors.mjs";
import { FRAGMENT } from "./pageMerge.mjs";

/* A page takes each change as it comes, because reading all of it at every letter
   would be slow. So a request made by hand could put something in it that no editor
   writes: a table cell a billion columns wide, which no browser could show, a heading
   of level 500 million, which took all the memory of the server when an agent read it,
   or words outside every paragraph, after which not even an earlier version could be
   brought back. Only what does such harm is refused here. Anything else an editor does
   not know it leaves out by itself, and refusing it would stop people who have a newer
   HQ open than the server is. */
const LARGEST = { level: 6, colspan: 1_000, rowspan: 10_000 };
/** Of a column, in pixels. */
const WIDEST = 100_000;

/** How wide the columns of a cell are, 0 for one that nobody has set. HQ could not read
    a page any more in which this said something else. */
const areWidths = (value) =>
  Array.isArray(value) &&
  value.length <= LARGEST.colspan &&
  value.every((w) => typeof w === "number" && w >= 0 && w <= WIDEST);

const isBlock = ({ content }) =>
  content instanceof Y.ContentType && content.type instanceof Y.XmlElement;

function isSound(item, top) {
  const setting = item.parentSub;
  if (setting === null) return item.parent !== top || isBlock(item);
  if (setting !== "colwidth" && !Object.hasOwn(LARGEST, setting)) return true;
  const value = item.content.getContent().at(-1);
  if (setting === "colwidth") return value === null || areWidths(value);
  return value === null || (value >= 0 && value <= LARGEST[setting]);
}

/** How far a page is, to say later what was added. */
export const stateOf = (doc) => Y.decodeStateVector(Y.encodeStateVector(doc));

/**
 * Throws when something harmful was added to a page.
 *
 * @param before what `stateOf` said before the change. Without it the whole page is new
 */
export function checkAdded(doc, before = new Map()) {
  const top = doc.getXmlFragment(FRAGMENT);
  for (const [client, items] of doc.store.clients)
    for (const item of newest(items, before.get(client) ?? 0))
      if (item instanceof Y.Item && !item.deleted && !isSound(item, top))
        throw new FileError("A page cannot hold that");
}

/** From the end, as a long page has many thousands and a change adds a few. */
function* newest(items, clock) {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (items[i].id.clock + items[i].length <= clock) return;
    yield items[i];
  }
}
