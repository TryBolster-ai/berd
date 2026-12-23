import { strFromU8, unzipSync } from "fflate";

/* The words in an office file. Most are zips of XML, which is enough to read the text
   without an office program. Read them in worker.mjs only: a file of a few hundred
   bytes can be made so that looking through it takes minutes.

   Old binary formats (doc, xls, ppt) are not read. */

/** Stops a small zip from filling the memory. */
const MAX_UNZIPPED = 80 * 1024 * 1024;
const MAX_ROWS = 5_000;

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text) =>
  text.replace(/&(#x?[\da-f]+|\w+);/gi, (whole, code) => {
    if (code[0] !== "#") return ENTITIES[code] ?? whole;
    const n =
      code[1] === "x"
        ? Number.parseInt(code.slice(2), 16)
        : Number.parseInt(code.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
  });
const plain = (xml) => decode(xml.replace(/<[^>]*>/g, ""));

/** Each paragraph on a line of its own. */
const paragraphs = (xml, tag) =>
  plain(
    xml
      .replace(new RegExp(`</${tag}>`, "g"), "\n")
      .replace(/<(w:tab|text:tab|w:br|a:br|text:line-break)\b[^>]*>/g, " "),
  )
    .replace(/[ \t]+\n/g, "\n")
    .trim();

function unzip(bytes, wanted) {
  let total = 0;
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (!wanted.test(f.name)) return false;
      total += f.originalSize;
      if (total > MAX_UNZIPPED) throw new Error("too large to read");
      return true;
    },
  });
  return Object.fromEntries(
    Object.entries(files).map(([name, data]) => [name, strFromU8(data)]),
  );
}

const numbered = (parts, pattern) =>
  Object.keys(parts)
    .filter((n) => pattern.test(n))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));

/** RTF writes letters outside of English as \'e9 or \u233? */
const rtfLetters = (text) =>
  text
    .replace(/\\u(-?\d+) ?\??/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\\'([\da-f]{2})/gi, (_, n) =>
      String.fromCharCode(Number.parseInt(n, 16)),
    );

const READERS = {
  docx(bytes) {
    const parts = unzip(
      bytes,
      /^word\/(document|header\d*|footer\d*|footnotes|comments)\.xml$/,
    );
    return ["word/document.xml", ...Object.keys(parts).sort()]
      .filter((n, i, all) => parts[n] && all.indexOf(n) === i)
      .map((n) => paragraphs(parts[n], "w:p"))
      .join("\n\n");
  },

  /** Rows as lines and cells apart by tabs, under the name of each sheet. */
  xlsx(bytes) {
    const parts = unzip(
      bytes,
      /^xl\/(workbook|sharedStrings|worksheets\/sheet\d+)\.xml$/,
    );
    const shared = [
      ...(parts["xl/sharedStrings.xml"] ?? "").matchAll(
        /<si\b[^>]*>([\s\S]*?)<\/si>/g,
      ),
    ].map((m) => plain(m[1]));
    const names = [
      ...(parts["xl/workbook.xml"] ?? "").matchAll(
        /<sheet\b[^>]*\bname="([^"]*)"/g,
      ),
    ].map((m) => decode(m[1]));
    return numbered(parts, /^xl\/worksheets\/sheet\d+\.xml$/)
      .map((n, i) => {
        const rows = [...parts[n].matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)]
          .slice(0, MAX_ROWS)
          .map((row) =>
            [...row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)]
              .map(([, attrs, inside = ""]) => {
                const value = inside.match(/<v>([\s\S]*?)<\/v>/)?.[1];
                return /\bt="s"/.test(attrs)
                  ? (shared[Number(value)] ?? "")
                  : value === undefined
                    ? plain(inside.match(/<is>([\s\S]*?)<\/is>/)?.[1] ?? "")
                    : decode(value);
              })
              .join("\t"),
          );
        return `# ${names[i] ?? `Sheet ${i + 1}`}\n${rows.join("\n")}`;
      })
      .join("\n\n");
  },

  pptx(bytes) {
    const parts = unzip(bytes, /^ppt\/(slides|notesSlides)\/\w+\.xml$/);
    return numbered(parts, /^ppt\/slides\/slide\d+\.xml$/)
      .map((n, i) => {
        const notes =
          parts[n.replace("slides/slide", "notesSlides/notesSlide")];
        return [
          `# Slide ${i + 1}`,
          paragraphs(parts[n], "a:p"),
          notes ? `Notes: ${paragraphs(notes, "a:p")}` : "",
        ]
          .filter(Boolean)
          .join("\n");
      })
      .join("\n\n");
  },

  odt: (bytes) =>
    paragraphs(
      unzip(bytes, /^content\.xml$/)["content.xml"] ?? "",
      "text:(?:p|h)",
    ),

  rtf: (bytes) =>
    rtfLetters(strFromU8(bytes, true))
      .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info)[\s\S]*?\}\}?/g, "")
      .replace(/\\pard?\b ?/g, "\n")
      .replace(/\\[a-z]+-?\d* ?|[{}]/gi, "")
      .trim(),
};

/** Formats that are the same inside. */
const SAME = {
  docm: "docx",
  dotx: "docx",
  xlsm: "xlsx",
  pptm: "pptx",
  ppsx: "pptx",
  ods: "odt",
  odp: "odt",
};
const readerFor = (ext) => READERS[SAME[ext] ?? ext];

export const isReadable = (ext) => readerFor(ext) !== undefined;
export const officeText = (ext, bytes) => readerFor(ext)(bytes);
