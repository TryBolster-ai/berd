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

/** HQ asks for the password when it hears this.
    @param isWrong they gave one already */
export const needsPassword = (isWrong) =>
  new OfficeError(
    "protected",
    isWrong ? "That is not the password." : "This file has a password.",
  );
/** The converter knows the way Microsoft's programs do it, and no other. */
const cannotUnlock = () =>
  new OfficeError(
    "sealed",
    "This file has a password. Take it off in the program it was made with, then upload it again.",
  );

/** A new file with a password is packed like an old one, with the real one inside. */
export const isLocked = (bytes) =>
  startsWith(bytes, OLE) && has(bytes, wide("EncryptedPackage"));

/** @returns how the converter should read these bytes */
export function formatOf(kind, ext, bytes) {
  if (bytes.length === 0)
    throw new OfficeError("empty", "There is nothing in this file.");
  if (TABLES.includes(ext)) return ext;
  if (isZip(bytes)) {
    const parts = readZip(bytes);
    if (mainPart(NEW_FORMAT[kind], parts)) return NEW_FORMAT[kind];
    if (parts.has("content.xml")) return OPEN_DOCUMENT[kind];
    if (parts.has("encrypted-package")) throw cannotUnlock();
  } else if (startsWith(bytes, OLE)) {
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
