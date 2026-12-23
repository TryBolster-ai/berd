/* What is taken over from the editors. The archive holds a gigabyte: five programs, in 45
   languages, with their manuals. HQ needs three of them, on a computer, in English. */

/** Words that are misspelt are found for these. Each one is a few megabytes, loaded only
    for a document in that language. */
const SPELLING = ["en_US", "en_GB", "en_CA", "en_AU"];

const LEFT_OUT = [
  // A code editor for macros. HQ never runs macros.
  /^web-apps\/vendor\/monaco\//,
  // The versions for phones, for showing a file in another page, and for forms.
  /^web-apps\/apps\/[^/]+\/(embed|forms|mobile)\//,
  // The manual, which is about ONLYOFFICE and not about HQ.
  /\/resources\/help\//,
  // Diagrams in the form of Visio.
  /^sdkjs\/visio\//,
  /^web-apps\/apps\/(visioeditor|pdfeditor)\//,
  // PDFs open in an editor of their own.
  /^sdkjs\/pdf\//,
  // Old versions of Internet Explorer.
  /\/main\/ie\//,
  /_ie\.js(\.mem)?$/,
  // For whoever works on the editors themselves.
  /\.map$/,
  // HQ is in English. 45 translations of every list and formula are 25 MB.
  /\/locale\/(?!en\.json$)[^/]+$/,
  /\/formula-lang\/(?!en(_desc)?\.json$)[^/]+$/,
];

/** Whether a file of the archive goes into HQ. The compressed copies in it are used too,
    so they count like the file they belong to. */
export function isTaken(name) {
  const plain = name.replace(/\.br$/, "");
  const [top, second] = plain.split("/");
  if (top === "dictionaries") return SPELLING.includes(second);
  return !LEFT_OUT.some((rule) => rule.test(plain));
}
