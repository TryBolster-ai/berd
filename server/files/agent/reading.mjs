import { numbered } from "./changes.mjs";
import { readDatabase } from "./databaseWork.mjs";
import { KIND_NAMES } from "./kindNames.mjs";

const MAX_FILE = 200_000;
export const MAX_OTHER = 40_000;
const LEFT_OUT = "[The rest is left out]";

export const cut = (text, max) =>
  text.length > max ? `${text.slice(0, max)}\n${LEFT_OUT}` : text;

/** Files as text for a model, always only those the person asking may open. */
export function createReading({ lookup, pages, content, search, databases }) {
  /** What it says by now, as this person may see it. */
  const wordsOf = (userId, { id, kind }) => {
    if (kind === "page") return pages.markdown(id);
    if (kind === "database") return databases.markdown(userId, id);
    return search.text(id);
  };

  const readOther = async (userId, id) => {
    try {
      const { file } = await lookup.open(userId, id);
      const text = await wordsOf(userId, file);
      return {
        name: file.title || "Untitled",
        text: `<file id="${file.id}" name="${file.title}" kind="${KIND_NAMES[file.kind]}">\n${cut(text, MAX_OTHER) || unreadable(file)}\n</file>`,
      };
    } catch {
      return {
        name: null,
        text: `There is no file "${id}" that they can open.`,
      };
    }
  };

  const textOf = async (userId, file, onScreen) => {
    if (file.kind === "page") {
      const seen = await pages.json(file.id);
      return { seen, text: numbered(seen) };
    }
    if (file.kind === "database")
      return readDatabase(databases, userId, file.id);
    // Changing text needs it letter for letter.
    if (file.kind === "text") {
      const { data } = await content.read(userId, file.id);
      return { seen: null, text: data.toString("utf8") };
    }
    // What is on their screen, when the editor could say, is newer than what is saved.
    return { seen: null, text: onScreen ?? (await search.text(file.id)) };
  };

  return {
    readOther,
    /**
     * The open file.
     *
     * @returns `text` for the model, `seen` for placing changes in a page or a
     *   database, and `whole` unless the end was left out
     */
    async open(userId, file, onScreen) {
      const { seen, text } = await textOf(userId, file, onScreen);
      return {
        seen,
        text: cut(text, MAX_FILE).trim()
          ? cut(text, MAX_FILE)
          : unreadable(file),
        whole: text.length <= MAX_FILE,
      };
    },
    /** What the model asked to find or to open, in words it can go on with. */
    async lookUp(userId, wanted, onStep) {
      const found = [];
      for (const { search: words, open } of wanted.slice(0, 5)) {
        if (open) {
          const { name, text } = await readOther(userId, open);
          if (name) onStep(`Reading ${name}`);
          found.push(text);
          continue;
        }
        onStep(`Looking for "${words}"`);
        const hits = await search.find(userId, words, { limit: 8 });
        found.push(
          `Results for "${words}":\n${hits.map((h) => `- ${h.fileId} "${h.title}" (${h.kind}): ${h.snippet}`).join("\n") || "Nothing"}`,
        );
      }
      return found.join("\n\n");
    },
  };
}

/** A page without text is empty. A picture without text is not: HQ just cannot say
    what is on it, and neither should the agent. */
const unreadable = ({ kind }) =>
  ["page", "text"].includes(kind)
    ? "(empty)"
    : `(No text could be read from this ${KIND_NAMES[kind]}. You cannot see what is in it. Say so when it matters.)`;
