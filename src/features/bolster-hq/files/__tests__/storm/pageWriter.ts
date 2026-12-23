import { ySyncPluginKey } from "@tiptap/y-tiptap";
import * as Y from "yjs";
import type { Browser } from "./browser";
import type { Chance } from "./chance";
import { PEOPLE } from "./stage";

/** What everyone did with words, to look for them at the end. */
export interface Ledger {
  /** Who typed each word, and in which block. */
  typed: Map<string, { by: string; block: string }>;
  /** Words that someone deleted on purpose. */
  erased: Set<string>;
  /** Blocks that someone deleted with everything in them, also what others were just
      typing there. */
  dropped: Set<string>;
  /** Words that came back when someone took back a deletion, and are theirs since. */
  broughtBack: Set<string>;
}
export const newLedger = (): Ledger => ({
  typed: new Map(),
  erased: new Set(),
  dropped: new Set(),
  broughtBack: new Set(),
});

/* Also when others changed the word before it at the same moment, and what is left of
   that stands against it. That is not nice to read, but no word is lost. It used to count
   as one, and this test failed now and then. */
const WORD = new RegExp(`(?:${PEOPLE.join("|")})\\d+`, "g");
export const wordsIn = (text: string) => text.match(WORD) ?? [];

let made = 0;
const next = () => {
  made += 1;
  return made;
};

/** Someone who writes in a page, a word at a time so that each can be found again. */
export function writeIn(
  { person, syncPage, OwnUndo }: Browser,
  fileId: string,
  ledger: Ledger,
  { below, from, random }: Chance,
) {
  const states: [string, string?][] = [];
  const sync = syncPage(fileId, {
    canWrite: true,
    tell: (...state) => states.push(state),
  });
  const page = sync.doc.getXmlFragment("default");
  const undo = new OwnUndo(sync.doc);
  const all = () => wordsIn(page.toString().replace(/<[^>]*>/g, " "));

  const blocks = () =>
    page.toArray().filter((b): b is Y.XmlElement => b instanceof Y.XmlElement);
  const idOf = (block: Y.XmlElement) => block.getAttribute("blockId") ?? "";
  const textOf = (block: Y.XmlElement) =>
    block.toArray().find((t): t is Y.XmlText => t instanceof Y.XmlText);
  const newWord = (block: string) => {
    const word = `${person}${next()}`;
    ledger.typed.set(word, { by: person, block });
    return word;
  };

  const write = () => {
    const block = from(blocks());
    const text = block && textOf(block);
    if (!text) return addBlock();
    const now = text.toString();
    const gaps = [0, ...[...now.matchAll(/ /g)].map((m) => m.index + 1)];
    text.insert(from(gaps), `${newWord(idOf(block))} `);
  };
  const addBlock = () => {
    const block = new Y.XmlElement("paragraph");
    const id = `b-${person}-${next()}`;
    block.setAttribute("blockId", id);
    block.insert(0, [new Y.XmlText(`${newWord(id)} `)]);
    page.insert(below(page.length + 1), [block]);
  };
  const erase = () => {
    const block = from(blocks());
    const text = block && textOf(block);
    const found = text && from([...text.toString().matchAll(/\S+ /g)]);
    if (!text || !found) return;
    for (const word of wordsIn(found[0])) ledger.erased.add(word);
    text.delete(found.index, found[0].length);
  };
  const dropBlock = () => {
    const at = below(page.length);
    const block = page.get(at);
    if (page.length < 6 || !(block instanceof Y.XmlElement)) return;
    ledger.dropped.add(idOf(block));
    for (const word of wordsIn(block.toString())) ledger.erased.add(word);
    page.delete(at, 1);
  };
  const takeBack = () => {
    const before = new Set(all());
    const had = new Set(blocks().map(idOf));
    undo.undo();
    const after = new Set(all());
    for (const block of blocks()) had.delete(idOf(block));
    for (const id of had) ledger.dropped.add(id);
    for (const word of before) if (!after.has(word)) ledger.erased.add(word);
    for (const word of after)
      if (!before.has(word)) ledger.broughtBack.add(word);
  };

  return {
    ready: sync.ready,
    flush: sync.flush,
    close: sync.close,
    /** How saving went, the newest last. */
    states,
    text: () => page.toString(),
    act() {
      const what = random();
      undo.stopCapturing();
      if (what > 0.95) return takeBack();
      sync.doc.transact(() => {
        if (what < 0.6) write();
        else if (what < 0.75) addBlock();
        else if (what < 0.91) erase();
        else dropBlock();
      }, ySyncPluginKey); // As the editor does it, so that undo knows it.
    },
  };
}
