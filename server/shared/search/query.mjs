/* What someone means by the words in the search box. The browser finds names with
   it at once and the server finds contents, so both must read a search the same
   way. */

/** What people call each kind of file. An extension works too, as in type:png. */
const KIND_WORDS = {
  folder: ["folder", "folders"],
  page: ["page", "pages", "note"],
  database: ["database", "table"],
  document: ["document", "documents", "doc", "docs", "word"],
  sheet: ["spreadsheet", "spreadsheets", "sheet", "sheets", "excel"],
  slides: ["slides", "slide", "presentation", "presentations", "powerpoint"],
  pdf: ["pdf", "pdfs"],
  image: ["image", "images", "photo", "photos", "picture", "pictures"],
  video: ["video", "videos", "movie"],
  audio: ["audio", "sound", "music"],
  text: ["text", "code"],
  other: ["other"],
};

/** Small letters without accents, so "cafe" finds "Café". */
export const plain = (text) =>
  String(text ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ");

const MAX_TERMS = 12;
const TOKEN = /(-?)(?:([a-z]+):)?(?:"([^"]*)"?|(\S+))/giu;
const DATE = /^\d{4}(-\d{2}(-\d{2})?)?$/;

/**
 * Reads a search: words, "exact phrases", -without, title:, type:, owner:,
 * before:, after: and is:starred.
 *
 * An operator that is not finished yet is left out, so that results do not vanish
 * while someone types one. Several of the same operator mean any of them.
 *
 * @param write how to write the words down. The server also needs them with their
 *   accents, because its database can only look for text as it was saved.
 */
export function readSearch(text, write = plain) {
  const search = {
    /** Words and phrases that must be in the name or the content. */
    terms: [],
    /** Must be in neither. */
    without: [],
    /** Must be in the name. */
    title: [],
    types: [],
    owners: [],
    starred: false,
    before: null,
    after: null,
  };
  for (const [whole, minus, operator, phrase, word] of String(
    text ?? "",
  ).matchAll(TOKEN)) {
    const value = write(phrase ?? word).trim();
    const key = operator?.toLowerCase();
    if (minus) add(search.without, value);
    else if (!key) {
      const unfinished = value.endsWith(":") && value.slice(0, -1) in OPERATORS;
      if (!unfinished) add(search.terms, value);
    } else if (key in OPERATORS) OPERATORS[key](search, value);
    // Not an operator after all, such as a web address.
    else add(search.terms, write(whole));
  }
  return search;
}

const add = (list, value) => {
  if (value && list.length < MAX_TERMS && !list.includes(value))
    list.push(value);
};

const OPERATORS = {
  title: (s, v) => add(s.title, v),
  type: (s, v) => add(s.types, v),
  owner: (s, v) => add(s.owners, v),
  is: (s, v) => {
    if (v === "starred") s.starred = true;
  },
  before: (s, v) => {
    if (DATE.test(v)) s.before = v;
  },
  after: (s, v) => {
    if (DATE.test(v)) s.after = v;
  },
};

/** Whether there is anything to look for yet. */
export const isEmptySearch = (s) =>
  !s.terms.length &&
  !s.without.length &&
  !s.title.length &&
  !s.types.length &&
  !s.owners.length &&
  !s.starred &&
  !s.before &&
  !s.after;

/**
 * Everything about a search but its words.
 *
 * Days are compared as they are in UTC, so a change made late in the evening can
 * count for the next day.
 *
 * @param file kind, ext, ownerId, updatedAt and starred
 * @param people everyone, with id, name and handle
 */
export function fitsSearch(search, file, { me, people }) {
  const isOwner = (who) =>
    who === "me"
      ? file.ownerId === me
      : people.some(
          (p) =>
            p.id === file.ownerId &&
            [p.name, p.handle, p.id].some((n) =>
              plain(n).replace(/^@/, "").includes(who.replace(/^@/, "")),
            ),
        );
  // The start of a word will do, so there are results from the first letter on.
  const isType = (type) =>
    file.ext === type ||
    (KIND_WORDS[file.kind] ?? []).some((w) => w.startsWith(type));
  return (
    (!search.types.length || search.types.some(isType)) &&
    (!search.owners.length || search.owners.some(isOwner)) &&
    (!search.starred || file.starred) &&
    (!search.before || file.updatedAt < search.before) &&
    (!search.after || file.updatedAt >= search.after)
  );
}

/** The name people search by: with its extension, which they see in the list. */
export const searchName = ({ title, ext }) =>
  plain(ext ? `${title}.${ext}` : title);

/** Whether the words are there. `body` is what is in the file, when it is known. */
export function hasWords(search, name, body = "") {
  const has = (t) => name.includes(t) || body.includes(t);
  return (
    search.terms.every(has) &&
    !search.without.some(has) &&
    search.title.every((t) => name.includes(t))
  );
}

/** How well a name fits, highest first. Names always come before contents. Among
    those with as many of the words, the words as they were typed count, then the
    start of the name, then the start of a word. */
export function nameScore(search, name) {
  const wanted = [...search.terms, ...search.title];
  const inName = wanted.filter((t) => name.includes(t));
  if (inName.length === 0) return 0;
  const typed = wanted.join(" ");
  const startsWord = inName.some((t) => ` ${name}`.includes(` ${t}`));
  const how =
    name.replace(/\.[a-z0-9]{1,10}$/, "") === typed
      ? 4
      : name.startsWith(typed)
        ? 3
        : name.includes(typed)
          ? 2
          : Number(startsWord);
  return inName.length * 5 + how;
}
