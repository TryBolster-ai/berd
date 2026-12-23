import { isPlainText } from "./kinds.mjs";
import { isReadable } from "./reading/office.mjs";
import { createReader } from "./reading/thread.mjs";

/* The words in a file, for search and for agents. Plain text is taken as it is. PDFs
   and office files are read in a thread of their own, away from the rest of the server.

   Old office files (doc, xls, ppt), scans, pictures, video and sound give nothing, so
   only their names are found. HQ does not read pictures of text. */

/* An upload waits for this. */
const reader = createReader({ longestMs: 15_000 });

export async function extractText({ kind, ext }, buffer) {
  if (isPlainText({ kind, ext })) return buffer.toString("utf8");
  if (ext !== "pdf" && !isReadable(ext)) return "";
  return reader.read({ ext, bytes: buffer });
}
