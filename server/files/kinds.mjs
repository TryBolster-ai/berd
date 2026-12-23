/* What a file is decides what opens it. The browser has the same list of kinds in
   files/types.ts. */

const EXTENSIONS = {
  // Markdown opens as a page and is saved as one.
  page: ["md", "markdown"],
  document: ["docx", "doc", "odt", "rtf", "docm", "dotx"],
  sheet: ["xlsx", "xls", "ods", "csv", "tsv", "xlsm"],
  slides: ["pptx", "ppt", "odp", "ppsx", "pptm"],
  pdf: ["pdf"],
  image: ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg"],
  video: ["mp4", "webm", "mov", "m4v"],
  audio: ["mp3", "wav", "m4a", "ogg", "flac", "aac"],
  text: [
    ..."txt log json yaml yml toml xml html htm css js mjs jsx ts tsx py rb go rs java c h cpp sh sql env ini".split(
      " ",
    ),
  ],
};

const MIME = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  doc: "application/msword",
  xls: "application/vnd.ms-excel",
  ppt: "application/vnd.ms-powerpoint",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
  rtf: "application/rtf",
  csv: "text/csv; charset=utf-8",
  tsv: "text/tab-separated-values; charset=utf-8",
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  flac: "audio/flac",
  aac: "audio/aac",
};

const KIND_OF = Object.fromEntries(
  Object.entries(EXTENSIONS).flatMap(([kind, list]) =>
    list.map((ext) => [ext, kind]),
  ),
);

/** Made in HQ rather than uploaded, and what a new one is saved as. */
export const NEW_KINDS = {
  folder: "",
  page: "",
  database: "",
  document: "docx",
  sheet: "xlsx",
  slides: "pptx",
};

/** Kept as rows in the database. Everything else is bytes in the blob store. */
export const isPage = (kind) => kind === "page";
export const hasContent = (kind) => kind !== "folder" && kind !== "database";
export const isOffice = (kind) =>
  kind === "document" || kind === "sheet" || kind === "slides";
/** Its bytes are the words in it. A table of text opens as a spreadsheet and is one of
    these all the same. */
export const isPlainText = ({ kind, ext }) =>
  kind === "text" || ext === "csv" || ext === "tsv";

/** "Budget.final.XLSX" is a sheet called "Budget.final". The type a browser sends
    is ignored, because it is often missing or wrong for office files. */
export function fromFilename(name) {
  const clean =
    String(name ?? "")
      .split(/[\\/]/)
      .pop()
      // biome-ignore lint/suspicious/noControlCharactersInRegex: they break headers and lists
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .trim() || "Untitled";
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 ? clean.slice(dot + 1).toLowerCase() : "";
  // "Meeting 3.4 notes" has no extension.
  const real = /^[a-z0-9]{1,10}$/.test(ext) ? ext : "";
  return {
    title: (real ? clean.slice(0, dot) : clean).slice(0, 300),
    ext: real,
    kind: KIND_OF[real] ?? "other",
    mime: mimeOf(real),
  };
}

export const mimeOf = (ext) =>
  MIME[ext] ??
  (KIND_OF[ext] === "text"
    ? "text/plain; charset=utf-8"
    : "application/octet-stream");

export const filename = (file) =>
  file.kind === "page"
    ? `${file.title}.md`
    : file.ext
      ? `${file.title}.${file.ext}`
      : file.title;
