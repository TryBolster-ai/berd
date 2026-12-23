import * as Y from "yjs";

/**
 * Who wrote which letters of a page, for its history.
 *
 * One list for each run of text, in the order they are on the page, holding
 * [number of letters, person] pairs. Yjs remembers which client typed each letter
 * and nothing else, so `people` says who that client was. What an agent wrote has
 * "agent:" before the person who asked for it. Deleted letters are gone
 * and have no author: the history shows them under everyone who worked on that
 * entry.
 */
export function blameOf(fragment, people) {
  const texts = [];
  const visit = (node) => {
    if (node instanceof Y.XmlText) {
      const runs = [];
      for (let item = node._start; item; item = item.right) {
        if (item.deleted || !item.countable) continue;
        const author = people.get(String(item.id.client)) ?? null;
        const last = runs.at(-1);
        if (last && last[1] === author) last[0] += item.length;
        else runs.push([item.length, author]);
      }
      texts.push(runs);
      return;
    }
    for (const child of node.toArray()) visit(child);
  };
  visit(fragment);
  return texts;
}

/** The clients that added something in an update. */
export const clientsIn = (update) => [
  ...new Set(Y.decodeUpdate(update).structs.map((s) => String(s.id.client))),
];
