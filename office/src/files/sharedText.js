/* The list that a spreadsheet keeps the words of its cells in, "sharedStrings.xml". */

const LINKS = /^xl\/_rels\/workbook\d*\.xml\.rels$/i;
const TYPES = "[Content_Types].xml";
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const LINK =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings";
const TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml";

const FIRST_LINE = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

/** @param parts of the file, see zip.js,
           with `read` and `write` for one part as text
    @returns the way to put more words in it */
export async function openSharedText({ parts, read, write }) {
  const links = [...parts.keys()].find((name) => LINKS.test(name));
  const [line] =
    (await read(links)).match(/<[^>]*relationships\/sharedStrings"[^>]*>/) ??
    [];
  const target = /Target="([^"]+)"/.exec(line)?.[1] ?? "sharedStrings.xml";
  const list = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
  const known = parts.has(list) ? await read(list) : "";
  const before = known.match(/<(?:[\w.-]+:)?si\b/g)?.length ?? 0;
  /** What goes at the end of the list, and where each text is in it. */
  const added = new Map();

  const link = async () => {
    const add = async (to, end, more) =>
      write(
        to,
        (await read(to)).replace(end, (last) => more + last),
      );
    await add(
      TYPES,
      /<\/Types>\s*$/,
      `<Override PartName="/${list}" ContentType="${TYPE}"/>`,
    );
    await add(
      links,
      /<\/Relationships>\s*$/,
      `<Relationship Id="hqSharedStrings" Type="${LINK}" Target="/${list}"/>`,
    );
  };

  return {
    /** @param words as the file has them, with bold and the like
        @returns their number in the list */
    placeOf(words) {
      if (!added.has(words)) added.set(words, before + added.size);
      return added.get(words);
    },
    async save() {
      if (added.size === 0) return;
      const items = [...added.keys()]
        .map((words) => `<si xmlns="${MAIN}">${words}</si>`)
        .join("");
      await write(
        list,
        before
          ? known
              .replace(/\b(count|uniqueCount)="\d+"/g, "")
              .replace(/<\/((?:[\w.-]+:)?)sst>\s*$/, `${items}</$1sst>`)
          : `${FIRST_LINE}<sst xmlns="${MAIN}">${items}</sst>`,
      );
      if (!line) await link();
    },
  };
}
