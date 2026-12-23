import * as Y from "yjs";
import { fromBase64 } from "../../editors/page/sync/bytes";
import { wordsIn } from "./pageWriter";

export interface Node {
  type: string;
  text?: string;
  content?: Node[];
}

/** The page that someone gets who has nothing of it yet, written like `text` of a
    writer. */
export function pageFrom(update: string) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, fromBase64(update));
  return doc.getXmlFragment("default").toString();
}

export const withoutTags = (xml: string) => xml.replace(/<[^>]*>/g, " ");

export const textOf = (node: Node): string =>
  node.text ?? (node.content ?? []).map(textOf).join(" ");

/** Everyone who wrote a part of each word, from the blame in the history. Only for
    pages of plain paragraphs. */
export function writersOf(
  doc: Node,
  blame: [number, string | null][][],
): [string, (string | null)[]][] {
  return (doc.content ?? []).flatMap((block, i) => {
    const by = blame[i].flatMap(([length, who]) => Array(length).fill(who));
    const text = textOf(block);
    let at = 0;
    return wordsIn(text).map((word): [string, (string | null)[]] => {
      const start = text.indexOf(word, at);
      at = start + word.length;
      return [word, [...new Set(by.slice(start, at))]];
    });
  });
}
