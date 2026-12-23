import { OfficeError } from "../conversation.js";
import { isZip, readZip } from "./zip.js";

/* What a file is, by what is in it. The ending of its name is often wrong: many programs
   save a web page or a text and call it .doc. The converter turns such a file into an
   empty document without a word, which must never be taken for the file. */

/** The form each kind is edited and saved in. */
export const NEW_FORMAT = { document: "docx", sheet: "xlsx", slides: "pptx" };

/** The part that every such file has. The web versions of Office sometimes add a number. */
const MAIN_PART = {
  docx: /^word\/document\d*\.xml$/i,
  xlsx: /^xl\/workbook\d*\.xml$/i,
  pptx: /^ppt\/presentation\d*\.xml$/i,
};
const mainPart = (ext, parts) =>
  [...parts].find(([name]) => MAIN_PART[ext].test(name))?.[1];
const OPEN_DOCUMENT = { document: "odt", sheet: "ods", slides: "odp" };
const OLD = { document: "doc", sheet: "xls", slides: "ppt" };
const TABLES = ["csv", "tsv"];

const OLE = [0xd0, 0xcf, 0x11, 0xe0];
const startsWith = (bytes, start) => start.every((b, i) => bytes[i] === b);
const has = (bytes, text) =>
  new TextDecoder("latin1").decode(bytes).includes(text);
/** As names are written in the old format, with two bytes for a letter. */
const wide = (text) => [...text].map((letter) => `${letter}\0`).join("");

/** HQ has no place to ask for a password, and could not save the file with it again. */
export const hasPassword = () =>
  new OfficeError(
    "protected",
    "This file has a password. Take it off in the program it was made with, then upload it again.",
  );

/** @returns how the converter should read these bytes */
export function formatOf(kind, ext, bytes) {
  if (bytes.length === 0)
    throw new OfficeError("empty", "There is nothing in this file.");
  if (TABLES.includes(ext)) return ext;
  if (isZip(bytes)) {
    const parts = readZip(bytes);
    if (mainPart(NEW_FORMAT[kind], parts)) return NEW_FORMAT[kind];
    if (parts.has("content.xml")) return OPEN_DOCUMENT[kind];
    if (parts.has("encrypted-package")) throw hasPassword();
  } else if (startsWith(bytes, OLE)) {
    // A new file with a password is packed like an old one.
    if (has(bytes, wide("EncryptedPackage"))) throw hasPassword();
    return OLD[kind];
  } else if (kind === "document" && has(bytes.subarray(0, 8), "{\\rtf"))
    return "rtf";
  throw new OfficeError(
    "damaged",
    "This is not an office file, or it is damaged.",
  );
}

/** Throws unless this is a whole office file that can be put in the place of the last
    one. */
export function checkWritten(ext, bytes) {
  const problem = (text) => new OfficeError("damaged", text);
  if (!bytes?.length || !isZip(bytes))
    throw problem("The file came out empty.");
  const parts = readZip(bytes);
  if (!mainPart(ext, parts)?.size)
    throw problem("The file came out without its text.");
  return parts;
}
